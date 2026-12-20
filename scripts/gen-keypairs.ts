import { Keypair } from "@stellar/stellar-sdk";

const roles = ["ADMIN", "OPERATOR", "SHAREHOLDER"] as const;
const fundTestnet = process.argv.includes("--fund");

async function main() {
  console.log("Generating Stellar Ed25519 keypairs for TradeWise:\n");

  for (const role of roles) {
    const kp = Keypair.random();
    console.log(`[${role}]`);
    console.log(`  Public Key : ${kp.publicKey()}`);
    console.log(`  Secret Key : ${kp.secret()}`);

    if (fundTestnet) {
      const res = await fetch(
        `https://friendbot.stellar.org?addr=${encodeURIComponent(kp.publicKey())}`,
      );
      console.log(`  Friendbot  : ${res.ok ? "funded (Testnet)" : `failed (${res.status})`}`);
    }
    console.log();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
