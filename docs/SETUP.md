# Stellar-Save Development Setup and Deployment Guide

This guide walks you through setting up your development environment for Stellar-Save and deploying to Stellar testnet.

## Table of Contents

1. [Prerequisites](#prerequisites)
2. [Environment Setup](#environment-setup)
3. [Building Contracts](#building-contracts)
4. [Running Tests](#running-tests)
5. [Deploying to Testnet](#deploying-to-testnet)
6. [Verification](#verification)
7. [Troubleshooting](#troubleshooting)

## Prerequisites

### System Requirements

- **OS**: macOS, Linux, or Windows (with WSL2)
- **RAM**: 4GB minimum (8GB recommended)
- **Disk**: 5GB free space

### Required Software

#### 1. Rust Toolchain

Stellar-Save requires Rust 1.70 or higher.

**Install Rust:**
```bash
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
source "$HOME/.cargo/env"
```

**Verify installation:**
```bash
rustc --version
cargo --version
```

**Install Soroban target:**
```bash
rustup target add wasm32-unknown-unknown
```

#### 2. Soroban CLI

The Soroban CLI is required for smart contract development.

**Install via Homebrew (macOS/Linux):**
```bash
brew install stellar/tap/soroban-cli
```

**Install from source:**
```bash
cargo install soroban-cli --version 20.4.0
```

**Verify installation:**
```bash
soroban --version
```

#### 3. Stellar CLI

The Stellar CLI manages identities and networks.

**Install via Homebrew:**
```bash
brew install stellar/tap/stellar-cli
```

**Install from source:**
```bash
cargo install stellar-cli --version 20.4.0
```

**Verify installation:**
```bash
stellar --version
```

#### 4. Node.js and pnpm

For frontend and tooling (optional for contract development).

**Install Node.js (18+ recommended):**
```bash
# macOS
brew install node

# Linux
sudo apt-get update
sudo apt-get install nodejs

# Or use nvm
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.39.0/install.sh | bash
nvm install 18
```

**Install pnpm:**
```bash
npm install -g pnpm
```

**Verify installation:**
```bash
node --version
pnpm --version
```

#### 5. Docker (Optional)

For running a local Stellar/Soroban network.

**Install Docker:**
```bash
# macOS
brew install docker

# Linux
sudo apt-get install docker.io

# Windows
Download from https://www.docker.com/products/docker-desktop
```

**Verify installation:**
```bash
docker --version
```

#### 6. Git

For cloning the repository and version control.

**Install Git:**
```bash
# macOS
brew install git

# Linux
sudo apt-get install git

# Windows
Download from https://git-scm.com/
```

## Environment Setup

### 1. Clone the Repository

```bash
git clone https://github.com/Xoulomon/Stellar-Save.git
cd Stellar-Save
```

### 2. Configure Environment Variables

Copy the example environment file:
```bash
cp .env.example .env
```

Edit `.env` with your configuration:
```bash
# Network selection
STELLAR_NETWORK=testnet          # Options: testnet, mainnet, futurenet, standalone

# RPC and API endpoints
STELLAR_RPC_URL=https://soroban-testnet.stellar.org
STELLAR_HORIZON_URL=https://horizon-testnet.stellar.org

# Contract addresses (populate after deployment)
CONTRACT_STELLAR_SAVE=                    # Will be set after deploy
STELLAR_SAVE_GROUP_1=                     # Test group IDs

# Account configuration
DEPLOYER_ACCOUNT=                         # Will be generated/set during deploy
ADMIN_ACCOUNT=                            # Admin account address

# Frontend configuration
VITE_STELLAR_NETWORK=testnet
VITE_STELLAR_RPC_URL=https://soroban-testnet.stellar.org
VITE_CONTRACT_ID=                         # Populated after deploy

# Logging
LOG_LEVEL=info
DEBUG=false
```

### 3. Network Configuration

Supported networks are defined in `environments.toml`:

**Testnet** (Recommended for development):
- Network: Stellar testnet
- RPC: https://soroban-testnet.stellar.org
- Horizon: https://horizon-testnet.stellar.org
- Faucet: https://friendbot.stellar.org

**Mainnet** (Production):
- Network: Stellar mainnet (live XLM)
- RPC: https://soroban-mainnet.stellar.org
- Horizon: https://horizon.stellar.org

**Futurenet** (Latest features):
- Network: Stellar futurenet
- RPC: https://soroban-futurenet.stellar.org
- Horizon: https://horizon-futurenet.stellar.org

**Standalone** (Local development):
- Network: Local Soroban network (requires Docker)
- RPC: http://localhost:8000
- Horizon: http://localhost:8000

### 4. Generate Deployer Identity

Create a Stellar account for contract deployment:

```bash
# Generate a new key pair
stellar keys generate deployer --network testnet

# View your public key
stellar keys address deployer --network testnet

# Save your secret key somewhere safe (consider using a hardware wallet for mainnet)
stellar keys show deployer --network testnet
```

Fund your account using the testnet faucet:
```bash
# Go to https://friendbot.stellar.org/
# Paste your public key (stellar keys address deployer --network testnet)
# Account will be funded with 10,000 XLM
```

Verify funding:
```bash
stellar account info deployer --network testnet
```

## Building Contracts

### Build Smart Contracts

```bash
# Build all contracts (Rust WASM)
./scripts/build.sh

# Or manually:
cd contracts/stellar-save
cargo build --target wasm32-unknown-unknown --release
cd ../..

# Output: contracts/stellar-save/target/wasm32-unknown-unknown/release/*.wasm
```

### Build Frontend (Optional)

```bash
# Install dependencies
pnpm install

# Build frontend
pnpm run build

# Output: dist/
```

## Running Tests

### Unit and Integration Tests

```bash
# Run all tests
cargo test

# Run tests for specific contract
cargo test --package stellar-save

# Run with verbose output
cargo test -- --nocapture

# Run specific test
cargo test test_create_group -- --nocapture
```

### Test Coverage

```bash
# Install tarpaulin for coverage
cargo install cargo-tarpaulin

# Generate coverage report
cargo tarpaulin --out Html --output-dir coverage/
```

### Run the Test Suite

```bash
# Using provided script
./scripts/test.sh

# Or manually:
cd contracts/stellar-save
cargo test --release
cd ../..
```

## Deploying to Testnet

### Step 1: Build Release WASM

```bash
./scripts/build.sh
```

### Step 2: Deploy Contract

Create a deployment script or use the provided one:

```bash
# Deploy using provided script
./scripts/deploy_testnet.sh

# Or manually deploy:
soroban contract deploy \
  --network testnet \
  --source deployer \
  --wasm contracts/stellar-save/target/wasm32-unknown-unknown/release/stellar_save.wasm
```

Expected output:
```
Creating contract...
Contract deployed successfully
Contract ID: CABC1234567890...
```

### Step 3: Save Contract ID

```bash
# Update your .env file
CONTRACT_STELLAR_SAVE=CABC1234567890...  # Your actual contract ID
```

### Step 4: Initialize Contract

```bash
# Set admin account
stellar keys generate admin --network testnet

# Initialize contract
soroban contract invoke \
  --network testnet \
  --source deployer \
  --id CABC1234567890 \
  -- initialize \
  --admin $(stellar keys address admin --network testnet)
```

### Complete Deployment Script Example

```bash
#!/bin/bash

# Source environment
source .env

echo "Building contracts..."
./scripts/build.sh

echo "Deploying to testnet..."
CONTRACT_ID=$(soroban contract deploy \
  --network testnet \
  --source deployer \
  --wasm contracts/stellar-save/target/wasm32-unknown-unknown/release/stellar_save.wasm)

echo "Contract deployed: $CONTRACT_ID"

echo "Initializing contract..."
soroban contract invoke \
  --network testnet \
  --source deployer \
  --id $CONTRACT_ID \
  -- initialize \
  --admin $(stellar keys address admin --network testnet)

echo "✅ Deployment complete!"
echo "Contract ID: $CONTRACT_ID"
```

## Verification

### Verify Deployment

```bash
# Check contract exists on testnet
stellar contract info --network testnet --id $CONTRACT_ID

# View contract state
soroban contract inspect --network testnet --id $CONTRACT_ID

# View contract code
soroban contract meta read --network testnet --id $CONTRACT_ID
```

### Test Contract Functions

```bash
# Create a test group
soroban contract invoke \
  --network testnet \
  --source deployer \
  --id $CONTRACT_ID \
  -- create_group \
  --contribution_amount 1000000 \
  --cycle_duration 604800 \
  --max_members 5

# Join group
soroban contract invoke \
  --network testnet \
  --source member1 \
  --id $CONTRACT_ID \
  -- join_group \
  --group_id 1

# Contribute
soroban contract invoke \
  --network testnet \
  --source member1 \
  --id $CONTRACT_ID \
  -- contribute \
  --group_id 1
```

### Monitor on Explorer

View contract and transactions on Stellar testnet explorer:
- https://stellar.expert/explorer/testnet/contract/CABC1234567890

## Troubleshooting

### "Command not found: soroban"

**Solution**: Re-install Soroban CLI or add to PATH:
```bash
export PATH="$HOME/.cargo/bin:$PATH"
source ~/.bashrc
```

### "rustup: command not found"

**Solution**: Install Rust following the Prerequisites section

### "Account not funded"

**Solution**: Use testnet faucet:
```bash
# Get your public key
PUBLIC_KEY=$(stellar keys address deployer --network testnet)

# Fund via browser: https://friendbot.stellar.org/
# Or via CLI if available
```

### Build fails with "WASM target not found"

**Solution**: Install the WASM target:
```bash
rustup target add wasm32-unknown-unknown
```

### Docker container won't start for standalone

**Solution**: Check Docker is running:
```bash
docker ps

# If Docker isn't running:
# macOS: open -a Docker
# Linux: sudo systemctl start docker
```

### Deployment timeout errors

**Solution**: 
1. Check network connection
2. Verify RPC endpoint is accessible
3. Ensure account is funded
4. Try with explicit timeout:
```bash
soroban contract deploy \
  --network testnet \
  --source deployer \
  --wasm contracts/stellar-save/target/wasm32-unknown-unknown/release/stellar_save.wasm \
  --timeout 60
```

## Next Steps

After successful deployment:

1. **Run tests on testnet**: Deploy test contracts and run integration tests
2. **Connect frontend**: Update frontend contract IDs and test wallet integration
3. **Monitor contract**: Set up alerts for contract events
4. **Document configuration**: Save deployment details for your team
5. **Plan upgrades**: Consider upgrade path using ADR-003

## Additional Resources

- [Soroban Documentation](https://soroban.stellar.org/)
- [Stellar CLI Reference](https://developers.stellar.org/docs/tools/stellar-cli)
- [Testnet Information](https://developers.stellar.org/docs/testnet)
- [Stellar Developers Discord](https://discord.gg/stellardev)

## Support

For issues or questions:
1. Check [Troubleshooting](#troubleshooting) section
2. Review [GitHub Issues](https://github.com/Xoulomon/Stellar-Save/issues)
3. Join [Stellar Developers Discord](https://discord.gg/stellardev)
4. See [Contributing Guidelines](../CONTRIBUTING.md)
