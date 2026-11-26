/**
 * Environment Variable Validation
 * 
 * This module validates required environment variables on app startup
 * and provides helpful error messages if configuration is missing or invalid.
 */

import { getAuthAppId, getBadgeAppId } from "./app-ids"

interface EnvValidationResult {
  isValid: boolean;
  errors: string[];
  warnings: string[];
}

/**
 * Validates all required environment variables for metaCAMPUS
 */
export function validateEnvironment(): EnvValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  // Required variables for wallet + smart contract architecture
  const requiredVars = {
    NEXT_PUBLIC_ALGOD_URL: process.env.NEXT_PUBLIC_ALGOD_URL || process.env.NEXT_PUBLIC_ALGOD_SERVER,
    NEXT_PUBLIC_INDEXER_URL: process.env.NEXT_PUBLIC_INDEXER_URL || process.env.NEXT_PUBLIC_INDEXER_SERVER,
    NEXT_PUBLIC_APP_ID: process.env.NEXT_PUBLIC_APP_ID,
    NEXT_PUBLIC_SUPER_ADMIN_WALLET: process.env.NEXT_PUBLIC_SUPER_ADMIN_WALLET,
  };

  // Legacy variables (optional, for backward compatibility)
  const legacyVars = {
    NEXT_PUBLIC_WEB3AUTH_CLIENT_ID: process.env.NEXT_PUBLIC_WEB3AUTH_CLIENT_ID,
    NEXT_PUBLIC_WEB3AUTH_NETWORK: process.env.NEXT_PUBLIC_WEB3AUTH_NETWORK,
    NEXT_PUBLIC_ALGORAND_APP_ID: process.env.NEXT_PUBLIC_ALGORAND_APP_ID,
  };

  // Check for missing required variables (app IDs are validated separately).
  Object.entries(requiredVars).forEach(([key, value]) => {
    if (key === 'NEXT_PUBLIC_APP_ID') {
      return;
    }
    if (!value || value === '' || value.includes('YOUR_')) {
      // Allow localhost URLs for development
      if (key.includes('URL') && value?.includes('localhost')) {
        return;
      }
      errors.push(
        `Missing or invalid ${key}. Please check your .env.local file (see .env.example or .env.localnet.example).`
      );
    }
  });

  // Validate Algod URL
  const algodUrl = requiredVars.NEXT_PUBLIC_ALGOD_URL;
  if (algodUrl && !algodUrl.startsWith('http://') && !algodUrl.startsWith('https://')) {
    errors.push(
      'NEXT_PUBLIC_ALGOD_URL must start with http:// or https://'
    );
  }

  // Validate Indexer URL
  const indexerUrl = requiredVars.NEXT_PUBLIC_INDEXER_URL;
  if (indexerUrl && !indexerUrl.startsWith('http://') && !indexerUrl.startsWith('https://')) {
    errors.push(
      'NEXT_PUBLIC_INDEXER_URL must start with http:// or https://'
    );
  }

  // Validate Super Admin Wallet format (basic Algorand address validation)
  const superAdminWallet = requiredVars.NEXT_PUBLIC_SUPER_ADMIN_WALLET;
  if (superAdminWallet && !superAdminWallet.includes('YOUR_')) {
    // Algorand addresses are 58 characters long and base32 encoded
    if (superAdminWallet.length !== 58) {
      warnings.push(
        'NEXT_PUBLIC_SUPER_ADMIN_WALLET does not appear to be a valid Algorand address (should be 58 characters).'
      );
    }
  }

  // App IDs come only from env. Empty values and 0 count as unset; there is no default.
  let authId: number | undefined
  let badgeId: number | undefined
  let authParseFailed = false
  let badgeParseFailed = false
  try {
    authId = getAuthAppId();
  } catch (error) {
    authParseFailed = true
    errors.push(error instanceof Error ? error.message : String(error));
  }
  try {
    badgeId = getBadgeAppId();
  } catch (error) {
    badgeParseFailed = true
    errors.push(error instanceof Error ? error.message : String(error));
  }
  if (!authParseFailed && !authId) {
    errors.push(
      'NEXT_PUBLIC_APP_ID is unset, empty, or 0. Deploy the auth / role app and set NEXT_PUBLIC_APP_ID in .env.local (see .env.example). There is no default application id.'
    );
  }
  if (!badgeParseFailed && !badgeId) {
    warnings.push(
      'NEXT_PUBLIC_BADGE_APP_ID is unset, empty, or 0 (NEXT_PUBLIC_ALGORAND_APP_ID is a legacy alias). On-chain badge calls will throw until a badge app id is set in .env.local. On LocalNet, per-campus badge ids live in localnet/.state.json.'
    );
  }

  // Validate network configuration (NEXT_PUBLIC_NETWORK is the preferred name;
  // NEXT_PUBLIC_ALGORAND_NETWORK remains as an alias).
  const network = (
    process.env.NEXT_PUBLIC_NETWORK || process.env.NEXT_PUBLIC_ALGORAND_NETWORK || ''
  ).trim().toLowerCase();
  const validNetworks = ['localnet', 'testnet', 'mainnet'];
  if (network && !validNetworks.includes(network)) {
    warnings.push(
      `Network is "${network}". Recommended values: ${validNetworks.join(', ')}`
    );
  }

  // Check for .env.local file existence (development only)
  if (process.env.NODE_ENV === 'development') {
    const hasEnvFile = Object.keys(requiredVars).some(key => 
      process.env[key] && !process.env[key]?.includes('YOUR_')
    );
    
    if (!hasEnvFile) {
      errors.push(
        'No .env.local file detected. Copy .env.example (TestNet) or .env.localnet.example (LocalNet) to .env.local and fill in the values.'
      );
    }
  }

  return {
    isValid: errors.length === 0,
    errors,
    warnings,
  };
}

/**
 * Logs validation results to console with appropriate formatting
 */
export function logValidationResults(result: EnvValidationResult): void {
  if (result.errors.length > 0) {
    console.error('\n❌ Environment Configuration Errors:\n');
    result.errors.forEach((error, index) => {
      console.error(`  ${index + 1}. ${error}`);
    });
    console.error('\n📖 Setup Instructions:');
    console.error('  1. Copy .env.example (TestNet) or .env.localnet.example (LocalNet) to .env.local');
    console.error('  2. Deploy the auth app (public/deploy.html or Lora on TestNet; npm run localnet:deploy on LocalNet)');
    console.error('  3. Set NEXT_PUBLIC_APP_ID and, for badge calls, NEXT_PUBLIC_BADGE_APP_ID. Do not commit app ids.');
    console.error('  4. Restart the dev server after changing .env.local\n');
  }

  if (result.warnings.length > 0) {
    console.warn('\n⚠️  Environment Configuration Warnings:\n');
    result.warnings.forEach((warning, index) => {
      console.warn(`  ${index + 1}. ${warning}`);
    });
    console.warn('');
  }

  if (result.isValid && result.warnings.length === 0) {
    console.log('✅ Environment configuration validated successfully\n');
  }
}

/**
 * Validates environment and throws error if invalid (for app startup)
 */
export function validateEnvironmentOrThrow(): void {
  const result = validateEnvironment();
  logValidationResults(result);

  if (!result.isValid) {
    throw new Error(
      'Invalid environment configuration. Please check the errors above and update your .env.local file.'
    );
  }
}

/**
 * Gets a required environment variable or throws an error
 */
export function getRequiredEnv(key: string): string {
  const value = process.env[key];
  
  if (!value || value === '' || value.includes('your_') || value.includes('YOUR_')) {
    throw new Error(
      `Missing required environment variable: ${key}. Please check your .env.local file.`
    );
  }
  
  return value;
}

/**
 * Gets an optional environment variable with a default value
 */
export function getOptionalEnv(key: string, defaultValue: string): string {
  const value = process.env[key];
  
  if (!value || value === '' || value.includes('your_') || value.includes('YOUR_')) {
    return defaultValue;
  }
  
  return value;
}

/**
 * Environment configuration object with validated values
 */
export const envConfig = {
  algorand: {
    algodUrl: () => getOptionalEnv('NEXT_PUBLIC_ALGOD_URL', 'http://localhost:8080'),
    indexerUrl: () => getOptionalEnv('NEXT_PUBLIC_INDEXER_URL', 'http://localhost:8980'),
    algodToken: () => getOptionalEnv('NEXT_PUBLIC_ALGOD_TOKEN', ''),
    indexerToken: () => getOptionalEnv('NEXT_PUBLIC_INDEXER_TOKEN', ''),
    appId: () => (getAuthAppId() ? String(getAuthAppId()) : ''),
    network: () => getOptionalEnv('NEXT_PUBLIC_ALGORAND_NETWORK', 'testnet'),
  },
  auth: {
    superAdminWallet: () => getOptionalEnv('NEXT_PUBLIC_SUPER_ADMIN_WALLET', ''),
  },
  storage: {
    sqliteDbPath: () => getOptionalEnv('SQLITE_DB_PATH', './data/metacampus.db'),
  },
  features: {
    enableUniversitySignup: () => getOptionalEnv('NEXT_PUBLIC_ENABLE_UNIVERSITY_SIGNUP', 'true') === 'true',
    enableIpfs: () => getOptionalEnv('NEXT_PUBLIC_ENABLE_IPFS', 'false') === 'true',
  },
  debug: {
    authLogging: () => getOptionalEnv('NEXT_PUBLIC_DEBUG_AUTH', 'false') === 'true',
  },
  // Legacy configuration (for backward compatibility)
  legacy: {
    web3authClientId: () => getOptionalEnv('NEXT_PUBLIC_WEB3AUTH_CLIENT_ID', ''),
    web3authNetwork: () => getOptionalEnv('NEXT_PUBLIC_WEB3AUTH_NETWORK', ''),
    algorandAppId: () => (getBadgeAppId() ? String(getBadgeAppId()) : ''),
  },
};
