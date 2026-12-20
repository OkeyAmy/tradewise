#![no_std]

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, symbol_short, token,
    Address, BytesN, Env, String, Symbol,
};

/// Scaling factor (1e12) for the MasterChef-style per-share dividend accumulator.
/// Keeps pro-rata dividend math exact across arbitrary share counts and 7-decimal stroops.
const ACC_PRECISION: i128 = 1_000_000_000_000;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum TreasuryError {
    AlreadyInitialized = 1,
    NotInitialized = 2,
    Unauthorized = 3,
    InvalidAmount = 4,
    ExceedsMaxShares = 5,
    TreasuryKilled = 6,
    NoSharesIssued = 7,
    NothingToClaim = 8,
    TradeNotFound = 9,
    InvalidSide = 10,
    AlreadyKilled = 11,
    DividendRoundNotFound = 12,
    ArithmeticOverflow = 13,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum DataKey {
    Config,
    AccDividendPerShare,
    Shareholder(Address),
    TradeCount,
    Trade(u64),
    DividendRoundCount,
    DividendRound(u64),
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct TreasuryConfig {
    pub admin: Address,
    pub operator: Address,
    pub quote_asset: Address,
    pub share_price_stroops: i128,
    pub max_shares: u64,
    pub total_shares_sold: u64,
    pub total_dividends_distributed: i128,
    pub total_realized_pnl: i128,
    pub killed: bool,
    pub kill_reason: String,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
struct ShareholderState {
    shares: u64,
    pending_dividends: i128,
    dividend_debt: i128,
    claimed_dividends: i128,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ShareholderInfo {
    pub shares: u64,
    pub claimable_dividends: i128,
    pub claimed_dividends: i128,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct TradeRecord {
    pub id: u64,
    pub pair: Symbol,
    pub side: Symbol,
    pub size_stroops: i128,
    pub price_stroops: i128,
    pub pnl_stroops: i128,
    pub memo_hash: BytesN<32>,
    pub timestamp: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct DividendRound {
    pub round_id: u64,
    pub total_amount_stroops: i128,
    pub total_shares_at_round: u64,
    pub per_share_scaled: i128,
    pub timestamp: u64,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct SharesPurchased {
    #[topic]
    pub buyer: Address,
    pub num_shares: u64,
    pub cost_stroops: i128,
    pub total_shares_sold: u64,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct DividendDistributed {
    #[topic]
    pub round_id: u64,
    pub total_amount_stroops: i128,
    pub per_share_scaled: i128,
    pub total_shares: u64,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct DividendClaimed {
    #[topic]
    pub shareholder: Address,
    pub amount_stroops: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct TradeRecorded {
    #[topic]
    pub trade_id: u64,
    #[topic]
    pub pair: Symbol,
    pub side: Symbol,
    pub size_stroops: i128,
    pub price_stroops: i128,
    pub pnl_stroops: i128,
    pub memo_hash: BytesN<32>,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct KillSwitchTriggered {
    #[topic]
    pub admin: Address,
    pub reason: String,
}

#[contract]
pub struct AgentTreasuryContract;

#[contractimpl]
impl AgentTreasuryContract {
    /// Initialize the TradeWise autonomous agent treasury on Stellar Soroban.
    pub fn initialize(
        env: Env,
        admin: Address,
        operator: Address,
        quote_asset: Address,
        share_price_stroops: i128,
        max_shares: u64,
    ) -> Result<(), TreasuryError> {
        if env.storage().instance().has(&DataKey::Config) {
            return Err(TreasuryError::AlreadyInitialized);
        }
        if share_price_stroops <= 0 || max_shares == 0 {
            return Err(TreasuryError::InvalidAmount);
        }

        let config = TreasuryConfig {
            admin,
            operator,
            quote_asset,
            share_price_stroops,
            max_shares,
            total_shares_sold: 0,
            total_dividends_distributed: 0,
            total_realized_pnl: 0,
            killed: false,
            kill_reason: String::from_str(&env, ""),
        };

        env.storage().instance().set(&DataKey::Config, &config);
        env.storage()
            .instance()
            .set(&DataKey::AccDividendPerShare, &0_i128);
        env.storage().instance().set(&DataKey::TradeCount, &0_u64);
        env.storage()
            .instance()
            .set(&DataKey::DividendRoundCount, &0_u64);

        Ok(())
    }

    /// Purchase agent equity shares using the configured SEP-41 quote asset (e.g. Stellar USDC or XLM).
    pub fn buy_shares(env: Env, buyer: Address, num_shares: u64) -> Result<i128, TreasuryError> {
        buyer.require_auth();

        let mut config = Self::load_config(&env)?;
        if config.killed {
            return Err(TreasuryError::TreasuryKilled);
        }
        if num_shares == 0 {
            return Err(TreasuryError::InvalidAmount);
        }

        let new_total_shares = config
            .total_shares_sold
            .checked_add(num_shares)
            .ok_or(TreasuryError::ArithmeticOverflow)?;
        if new_total_shares > config.max_shares {
            return Err(TreasuryError::ExceedsMaxShares);
        }

        let cost_stroops = (num_shares as i128)
            .checked_mul(config.share_price_stroops)
            .ok_or(TreasuryError::ArithmeticOverflow)?;

        // Pull SEP-41 quote asset into treasury contract
        let token_client = token::Client::new(&env, &config.quote_asset);
        token_client.transfer(&buyer, &env.current_contract_address(), &cost_stroops);

        // Settle any existing accrued dividends before updating share balance
        let acc = Self::load_acc(&env);
        let mut state = Self::load_shareholder_state(&env, &buyer);
        let accrued = Self::compute_unsettled(&state, acc)?;
        state.pending_dividends = state
            .pending_dividends
            .checked_add(accrued)
            .ok_or(TreasuryError::ArithmeticOverflow)?;
        state.shares = state
            .shares
            .checked_add(num_shares)
            .ok_or(TreasuryError::ArithmeticOverflow)?;
        state.dividend_debt = Self::entitled_from_acc(state.shares, acc)?;

        env.storage()
            .persistent()
            .set(&DataKey::Shareholder(buyer.clone()), &state);

        config.total_shares_sold = new_total_shares;
        env.storage().instance().set(&DataKey::Config, &config);

        SharesPurchased {
            buyer,
            num_shares,
            cost_stroops,
            total_shares_sold: new_total_shares,
        }
        .publish(&env);

        Ok(cost_stroops)
    }

    /// Deposit realized trading profits into the per-share dividend accumulator.
    pub fn distribute_dividend(
        env: Env,
        operator: Address,
        total_amount_stroops: i128,
    ) -> Result<u64, TreasuryError> {
        operator.require_auth();

        let mut config = Self::load_config(&env)?;
        if operator != config.operator {
            return Err(TreasuryError::Unauthorized);
        }
        if config.killed {
            return Err(TreasuryError::TreasuryKilled);
        }
        if total_amount_stroops <= 0 {
            return Err(TreasuryError::InvalidAmount);
        }
        if config.total_shares_sold == 0 {
            return Err(TreasuryError::NoSharesIssued);
        }

        // Transfer dividend pool from operator into the treasury contract
        let token_client = token::Client::new(&env, &config.quote_asset);
        token_client.transfer(
            &operator,
            &env.current_contract_address(),
            &total_amount_stroops,
        );

        let delta_scaled = total_amount_stroops
            .checked_mul(ACC_PRECISION)
            .ok_or(TreasuryError::ArithmeticOverflow)?
            / (config.total_shares_sold as i128);

        let new_acc = Self::load_acc(&env)
            .checked_add(delta_scaled)
            .ok_or(TreasuryError::ArithmeticOverflow)?;
        env.storage()
            .instance()
            .set(&DataKey::AccDividendPerShare, &new_acc);

        let round_id = env
            .storage()
            .instance()
            .get::<_, u64>(&DataKey::DividendRoundCount)
            .unwrap_or(0)
            .checked_add(1)
            .ok_or(TreasuryError::ArithmeticOverflow)?;

        let round = DividendRound {
            round_id,
            total_amount_stroops,
            total_shares_at_round: config.total_shares_sold,
            per_share_scaled: delta_scaled,
            timestamp: env.ledger().timestamp(),
        };

        env.storage()
            .persistent()
            .set(&DataKey::DividendRound(round_id), &round);
        env.storage()
            .instance()
            .set(&DataKey::DividendRoundCount, &round_id);

        config.total_dividends_distributed = config
            .total_dividends_distributed
            .checked_add(total_amount_stroops)
            .ok_or(TreasuryError::ArithmeticOverflow)?;
        env.storage().instance().set(&DataKey::Config, &config);

        DividendDistributed {
            round_id,
            total_amount_stroops,
            per_share_scaled: delta_scaled,
            total_shares: config.total_shares_sold,
        }
        .publish(&env);

        Ok(round_id)
    }

    /// Claim all owed SEP-41 quote asset dividends for a shareholder.
    /// Intentionally remains callable even when the emergency kill switch is active.
    pub fn claim_dividend(env: Env, shareholder: Address) -> Result<i128, TreasuryError> {
        shareholder.require_auth();

        let config = Self::load_config(&env)?;
        let acc = Self::load_acc(&env);
        let mut state = Self::load_shareholder_state(&env, &shareholder);

        let unsettled = Self::compute_unsettled(&state, acc)?;
        let owed = state
            .pending_dividends
            .checked_add(unsettled)
            .ok_or(TreasuryError::ArithmeticOverflow)?;

        if owed <= 0 {
            return Err(TreasuryError::NothingToClaim);
        }

        state.pending_dividends = 0;
        state.dividend_debt = Self::entitled_from_acc(state.shares, acc)?;
        state.claimed_dividends = state
            .claimed_dividends
            .checked_add(owed)
            .ok_or(TreasuryError::ArithmeticOverflow)?;

        env.storage()
            .persistent()
            .set(&DataKey::Shareholder(shareholder.clone()), &state);

        let token_client = token::Client::new(&env, &config.quote_asset);
        token_client.transfer(&env.current_contract_address(), &shareholder, &owed);

        DividendClaimed {
            shareholder,
            amount_stroops: owed,
        }
        .publish(&env);

        Ok(owed)
    }

    /// Record an autonomous SDEX / Stellar AMM trade execution on-chain for verifiable auditability.
    pub fn record_trade(
        env: Env,
        operator: Address,
        pair: Symbol,
        side: Symbol,
        size_stroops: i128,
        price_stroops: i128,
        pnl_stroops: i128,
        memo_hash: BytesN<32>,
    ) -> Result<u64, TreasuryError> {
        operator.require_auth();

        let mut config = Self::load_config(&env)?;
        if operator != config.operator {
            return Err(TreasuryError::Unauthorized);
        }
        if config.killed {
            return Err(TreasuryError::TreasuryKilled);
        }
        if side != symbol_short!("buy") && side != symbol_short!("sell") {
            return Err(TreasuryError::InvalidSide);
        }
        if size_stroops <= 0 || price_stroops <= 0 {
            return Err(TreasuryError::InvalidAmount);
        }

        let trade_id = env
            .storage()
            .instance()
            .get::<_, u64>(&DataKey::TradeCount)
            .unwrap_or(0)
            .checked_add(1)
            .ok_or(TreasuryError::ArithmeticOverflow)?;

        let record = TradeRecord {
            id: trade_id,
            pair: pair.clone(),
            side: side.clone(),
            size_stroops,
            price_stroops,
            pnl_stroops,
            memo_hash: memo_hash.clone(),
            timestamp: env.ledger().timestamp(),
        };

        env.storage()
            .persistent()
            .set(&DataKey::Trade(trade_id), &record);
        env.storage()
            .instance()
            .set(&DataKey::TradeCount, &trade_id);

        config.total_realized_pnl = config
            .total_realized_pnl
            .checked_add(pnl_stroops)
            .ok_or(TreasuryError::ArithmeticOverflow)?;
        env.storage().instance().set(&DataKey::Config, &config);

        TradeRecorded {
            trade_id,
            pair,
            side,
            size_stroops,
            price_stroops,
            pnl_stroops,
            memo_hash,
        }
        .publish(&env);

        Ok(trade_id)
    }

    /// Trigger the in-contract emergency kill switch.
    /// Halts new share purchases, trade recordings, and dividend rounds while keeping `claim_dividend` open.
    pub fn trigger_kill_switch(
        env: Env,
        admin: Address,
        reason: String,
    ) -> Result<(), TreasuryError> {
        admin.require_auth();

        let mut config = Self::load_config(&env)?;
        if admin != config.admin {
            return Err(TreasuryError::Unauthorized);
        }
        if config.killed {
            return Err(TreasuryError::AlreadyKilled);
        }

        config.killed = true;
        config.kill_reason = reason.clone();
        env.storage().instance().set(&DataKey::Config, &config);

        KillSwitchTriggered { admin, reason }.publish(&env);

        Ok(())
    }

    /// Returns whether the emergency kill switch has been triggered.
    pub fn is_killed(env: Env) -> bool {
        env.storage()
            .instance()
            .get::<_, TreasuryConfig>(&DataKey::Config)
            .map(|c| c.killed)
            .unwrap_or(false)
    }

    /// Returns the full treasury configuration and aggregate metrics.
    pub fn get_config(env: Env) -> Result<TreasuryConfig, TreasuryError> {
        Self::load_config(&env)
    }

    /// Returns a shareholder's share balance, currently claimable dividends, and lifetime claimed dividends.
    pub fn get_shareholder(env: Env, shareholder: Address) -> ShareholderInfo {
        let acc = Self::load_acc(&env);
        let state = Self::load_shareholder_state(&env, &shareholder);
        let unsettled = Self::compute_unsettled(&state, acc).unwrap_or(0);
        let claimable = state.pending_dividends.saturating_add(unsettled);

        ShareholderInfo {
            shares: state.shares,
            claimable_dividends: claimable,
            claimed_dividends: state.claimed_dividends,
        }
    }

    /// Returns a single recorded trade by 1-indexed trade ID.
    pub fn get_trade(env: Env, trade_id: u64) -> Result<TradeRecord, TreasuryError> {
        env.storage()
            .persistent()
            .get(&DataKey::Trade(trade_id))
            .ok_or(TreasuryError::TradeNotFound)
    }

    /// Returns total number of recorded trades.
    pub fn trade_count(env: Env) -> u64 {
        env.storage()
            .instance()
            .get(&DataKey::TradeCount)
            .unwrap_or(0)
    }

    /// Returns total number of dividend distribution rounds.
    pub fn dividend_round_count(env: Env) -> u64 {
        env.storage()
            .instance()
            .get(&DataKey::DividendRoundCount)
            .unwrap_or(0)
    }

    /// Returns metadata for a specific 1-indexed dividend round.
    pub fn get_dividend_round(env: Env, round_id: u64) -> Result<DividendRound, TreasuryError> {
        env.storage()
            .persistent()
            .get(&DataKey::DividendRound(round_id))
            .ok_or(TreasuryError::DividendRoundNotFound)
    }

    fn load_config(env: &Env) -> Result<TreasuryConfig, TreasuryError> {
        env.storage()
            .instance()
            .get(&DataKey::Config)
            .ok_or(TreasuryError::NotInitialized)
    }

    fn load_acc(env: &Env) -> i128 {
        env.storage()
            .instance()
            .get(&DataKey::AccDividendPerShare)
            .unwrap_or(0)
    }

    fn load_shareholder_state(env: &Env, shareholder: &Address) -> ShareholderState {
        env.storage()
            .persistent()
            .get(&DataKey::Shareholder(shareholder.clone()))
            .unwrap_or(ShareholderState {
                shares: 0,
                pending_dividends: 0,
                dividend_debt: 0,
                claimed_dividends: 0,
            })
    }

    fn entitled_from_acc(shares: u64, acc: i128) -> Result<i128, TreasuryError> {
        (shares as i128)
            .checked_mul(acc)
            .ok_or(TreasuryError::ArithmeticOverflow)
            .map(|v| v / ACC_PRECISION)
    }

    fn compute_unsettled(state: &ShareholderState, acc: i128) -> Result<i128, TreasuryError> {
        let entitled = Self::entitled_from_acc(state.shares, acc)?;
        Ok(entitled.saturating_sub(state.dividend_debt))
    }
}

#[cfg(test)]
mod test {
    use super::*;
    use soroban_sdk::{
        testutils::{Address as _, Ledger},
        token::{Client as TokenClient, StellarAssetClient},
        BytesN, Env, String,
    };

    const ONE_USDC: i128 = 10_000_000; // 7 decimals (Stellar stroops)

    struct TestFixture<'a> {
        env: Env,
        admin: Address,
        operator: Address,
        alice: Address,
        bob: Address,
        token_client: TokenClient<'a>,
        treasury_client: AgentTreasuryContractClient<'a>,
    }

    fn setup<'a>() -> TestFixture<'a> {
        let env = Env::default();
        env.mock_all_auths();
        env.ledger().set_timestamp(1_750_000_000);

        let admin = Address::generate(&env);
        let operator = Address::generate(&env);
        let alice = Address::generate(&env);
        let bob = Address::generate(&env);

        let token_admin = Address::generate(&env);
        let token_contract = env.register_stellar_asset_contract_v2(token_admin);
        let token_address = token_contract.address();
        let stellar_asset = StellarAssetClient::new(&env, &token_address);
        let token_client = TokenClient::new(&env, &token_address);

        // Mint 7-decimal USDC balances for testing
        stellar_asset.mint(&alice, &(50_000 * ONE_USDC));
        stellar_asset.mint(&bob, &(50_000 * ONE_USDC));
        stellar_asset.mint(&operator, &(50_000 * ONE_USDC));

        let contract_id = env.register(AgentTreasuryContract, ());
        let treasury_client = AgentTreasuryContractClient::new(&env, &contract_id);

        // 10 USDC per share, 10,000 max shares
        treasury_client.initialize(&admin, &operator, &token_address, &(10 * ONE_USDC), &10_000);

        TestFixture {
            env,
            admin,
            operator,
            alice,
            bob,
            token_client,
            treasury_client,
        }
    }

    #[test]
    fn test_initialize_and_prevent_reinit() {
        let f = setup();
        let cfg = f.treasury_client.get_config();
        assert_eq!(cfg.admin, f.admin);
        assert_eq!(cfg.operator, f.operator);
        assert_eq!(cfg.share_price_stroops, 10 * ONE_USDC);
        assert_eq!(cfg.max_shares, 10_000);
        assert_eq!(cfg.total_shares_sold, 0);
        assert!(!f.treasury_client.is_killed());

        let dup = f.treasury_client.try_initialize(
            &f.admin,
            &f.operator,
            &f.token_client.address,
            &(10 * ONE_USDC),
            &10_000,
        );
        assert_eq!(dup, Err(Ok(TreasuryError::AlreadyInitialized)));
    }

    #[test]
    fn test_buy_shares_and_enforce_cap() {
        let f = setup();
        let cost = f.treasury_client.buy_shares(&f.alice, &250);
        assert_eq!(cost, 2_500 * ONE_USDC);

        let cfg = f.treasury_client.get_config();
        assert_eq!(cfg.total_shares_sold, 250);
        assert_eq!(
            f.token_client.balance(&f.treasury_client.address),
            2_500 * ONE_USDC
        );

        let alice_info = f.treasury_client.get_shareholder(&f.alice);
        assert_eq!(alice_info.shares, 250);
        assert_eq!(alice_info.claimable_dividends, 0);

        // Attempt to exceed 10,000 max shares
        let over = f.treasury_client.try_buy_shares(&f.bob, &9_751);
        assert_eq!(over, Err(Ok(TreasuryError::ExceedsMaxShares)));
    }

    #[test]
    fn test_pro_rata_dividends_across_multiple_rounds_and_late_buyers() {
        let f = setup();

        // Alice buys 100 shares, Bob buys 300 shares (25% / 75% split)
        f.treasury_client.buy_shares(&f.alice, &100);
        f.treasury_client.buy_shares(&f.bob, &300);

        // Round 1: operator distributes 400 USDC -> Alice 100 USDC, Bob 300 USDC
        let round_1 = f
            .treasury_client
            .distribute_dividend(&f.operator, &(400 * ONE_USDC));
        assert_eq!(round_1, 1);
        assert_eq!(f.treasury_client.dividend_round_count(), 1);

        assert_eq!(
            f.treasury_client.get_shareholder(&f.alice).claimable_dividends,
            100 * ONE_USDC
        );
        assert_eq!(
            f.treasury_client.get_shareholder(&f.bob).claimable_dividends,
            300 * ONE_USDC
        );

        // Alice buys 200 MORE shares BEFORE claiming Round 1 (now 300 vs 300 -> 50% / 50%)
        // Her Round 1 entitlement must stay 100 USDC and not retroactively inflate.
        f.treasury_client.buy_shares(&f.alice, &200);
        assert_eq!(
            f.treasury_client.get_shareholder(&f.alice).claimable_dividends,
            100 * ONE_USDC
        );

        // Round 2: operator distributes 600 USDC -> Alice +300 USDC (400 total), Bob +300 USDC (600 total)
        let round_2 = f
            .treasury_client
            .distribute_dividend(&f.operator, &(600 * ONE_USDC));
        assert_eq!(round_2, 2);

        let alice_bal_before = f.token_client.balance(&f.alice);
        let alice_claimed = f.treasury_client.claim_dividend(&f.alice);
        assert_eq!(alice_claimed, 400 * ONE_USDC);
        assert_eq!(
            f.token_client.balance(&f.alice),
            alice_bal_before + 400 * ONE_USDC
        );

        let bob_bal_before = f.token_client.balance(&f.bob);
        let bob_claimed = f.treasury_client.claim_dividend(&f.bob);
        assert_eq!(bob_claimed, 600 * ONE_USDC);
        assert_eq!(
            f.token_client.balance(&f.bob),
            bob_bal_before + 600 * ONE_USDC
        );

        // Second claim with nothing owed must fail
        let second_claim = f.treasury_client.try_claim_dividend(&f.alice);
        assert_eq!(second_claim, Err(Ok(TreasuryError::NothingToClaim)));
    }

    #[test]
    fn test_record_trade_audit_and_auth() {
        let f = setup();
        let memo = BytesN::from_array(&f.env, &[0xAB; 32]);

        let trade_id = f.treasury_client.record_trade(
            &f.operator,
            &symbol_short!("XLM_USDC"),
            &symbol_short!("buy"),
            &(5_000 * ONE_USDC),
            &1_150_000, // 0.1150000 USDC/XLM
            &(42 * ONE_USDC),
            &memo,
        );
        assert_eq!(trade_id, 1);
        assert_eq!(f.treasury_client.trade_count(), 1);

        let stored = f.treasury_client.get_trade(&1);
        assert_eq!(stored.pair, symbol_short!("XLM_USDC"));
        assert_eq!(stored.side, symbol_short!("buy"));
        assert_eq!(stored.pnl_stroops, 42 * ONE_USDC);
        assert_eq!(stored.memo_hash, memo);

        let cfg = f.treasury_client.get_config();
        assert_eq!(cfg.total_realized_pnl, 42 * ONE_USDC);

        // Unauthorized caller cannot record trades
        let unauth = f.treasury_client.try_record_trade(
            &f.alice,
            &symbol_short!("XLM_USDC"),
            &symbol_short!("sell"),
            &(1_000 * ONE_USDC),
            &1_160_000,
            &0,
            &memo,
        );
        assert_eq!(unauth, Err(Ok(TreasuryError::Unauthorized)));

        // Invalid side rejected
        let bad_side = f.treasury_client.try_record_trade(
            &f.operator,
            &symbol_short!("XLM_USDC"),
            &symbol_short!("long"),
            &(1_000 * ONE_USDC),
            &1_160_000,
            &0,
            &memo,
        );
        assert_eq!(bad_side, Err(Ok(TreasuryError::InvalidSide)));
    }

    #[test]
    fn test_kill_switch_halts_trading_but_preserves_claims() {
        let f = setup();
        let memo = BytesN::from_array(&f.env, &[0x11; 32]);

        f.treasury_client.buy_shares(&f.alice, &100);
        f.treasury_client
            .distribute_dividend(&f.operator, &(250 * ONE_USDC));

        // Non-admin cannot trip kill switch
        let unauth = f
            .treasury_client
            .try_trigger_kill_switch(&f.operator, &String::from_str(&f.env, "not admin"));
        assert_eq!(unauth, Err(Ok(TreasuryError::Unauthorized)));

        // Admin trips kill switch
        f.treasury_client.trigger_kill_switch(
            &f.admin,
            &String::from_str(&f.env, "Operator heartbeat timeout exceeded"),
        );
        assert!(f.treasury_client.is_killed());

        // New trades, share purchases, and dividend distributions are halted
        assert_eq!(
            f.treasury_client.try_buy_shares(&f.bob, &10),
            Err(Ok(TreasuryError::TreasuryKilled))
        );
        assert_eq!(
            f.treasury_client.try_record_trade(
                &f.operator,
                &symbol_short!("XLM_USDC"),
                &symbol_short!("sell"),
                &(100 * ONE_USDC),
                &1_150_000,
                &0,
                &memo,
            ),
            Err(Ok(TreasuryError::TreasuryKilled))
        );
        assert_eq!(
            f.treasury_client
                .try_distribute_dividend(&f.operator, &(10 * ONE_USDC)),
            Err(Ok(TreasuryError::TreasuryKilled))
        );

        // Shareholders can STILL claim their owed dividends after kill switch!
        let claimed = f.treasury_client.claim_dividend(&f.alice);
        assert_eq!(claimed, 250 * ONE_USDC);
    }
}
