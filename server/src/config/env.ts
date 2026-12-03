import 'dotenv/config';

const localJwtSecret = 'claimproof-local-dev-secret';
const minimumProductionJwtSecretLength = 32;
const stripeBillingModes = ['disabled', 'test', 'live'] as const;

export type StripeBillingMode = (typeof stripeBillingModes)[number];

type EnvSource = Partial<
  Pick<
    NodeJS.ProcessEnv,
    | 'NODE_ENV'
    | 'PORT'
    | 'CLIENT_ORIGIN'
    | 'SERVER_PUBLIC_URL'
    | 'JWT_SECRET'
    | 'UPLOAD_ROOT'
    | 'STRIPE_SECRET_KEY'
    | 'STRIPE_WEBHOOK_SECRET'
    | 'STRIPE_PRICE_ID_MONTHLY'
    | 'STRIPE_PRICE_ID_YEARLY'
    | 'STRIPE_BILLING_MODE'
    | 'SMTP_HOST'
    | 'SMTP_PORT'
    | 'SMTP_SECURE'
    | 'SMTP_USER'
    | 'SMTP_PASS'
    | 'SMTP_FROM'
    | 'EMAIL_FROM'
    | 'EMAIL_PROVIDER'
    | 'RESEND_API_KEY'
    | 'PRELAUNCH_ROBOT_CIDRS'
    | 'SUPPORT_EMAIL'
    | 'ADMIN_EMAILS'
    | 'TRIAL_DAYS'
    | 'TRIAL_POLICY_START_AT'
    | 'REVENUECAT_WEBHOOK_SECRET'
    | 'REVENUECAT_SECRET_API_KEY'
    | 'REVENUECAT_PRODUCT_ID'
    | 'REVENUECAT_ENTITLEMENT_ID'
    | 'REVENUECAT_ALLOW_SANDBOX_EVENTS'
    | 'REVENUECAT_ALLOW_APPLE_SANDBOX_EVENTS'
    | 'GOOGLE_OAUTH_WEB_CLIENT_ID'
    | 'APPLE_OAUTH_AUDIENCES'
  >
>;

export function createEnv(source: EnvSource = process.env) {
  const nodeEnv = source.NODE_ENV ?? 'development';
  const jwtSecret = source.JWT_SECRET ?? (nodeEnv === 'production' ? undefined : localJwtSecret);
  const stripeBillingMode = parseStripeBillingMode(source.STRIPE_BILLING_MODE);
  const serverPublicUrl = normalizeServerPublicUrl(source.SERVER_PUBLIC_URL);

  if (!jwtSecret || (nodeEnv === 'production' && jwtSecret.length < minimumProductionJwtSecretLength)) {
    throw new Error(
      `JWT_SECRET must be at least ${minimumProductionJwtSecretLength} characters in production`
    );
  }
  if (nodeEnv === 'production' && stripeBillingMode !== 'disabled') {
    throw new Error('STRIPE_BILLING_MODE must remain disabled in production mobile-store billing mode');
  }
  if (nodeEnv === 'production' && !serverPublicUrl.startsWith('https://')) {
    throw new Error('SERVER_PUBLIC_URL must use HTTPS in production');
  }

  return {
    nodeEnv,
    port: Number(source.PORT ?? 4000),
    clientOrigin: source.CLIENT_ORIGIN ?? 'http://localhost:5173',
    serverPublicUrl,
    jwtSecret,
    jwtExpiresIn: '7d',
    uploadRoot: source.UPLOAD_ROOT ?? `${process.cwd()}/uploads`,
    stripe: {
      billingMode: stripeBillingMode,
      secretKey: source.STRIPE_SECRET_KEY ?? '',
      webhookSecret: source.STRIPE_WEBHOOK_SECRET ?? '',
      priceIds: {
        monthly: source.STRIPE_PRICE_ID_MONTHLY ?? '',
        yearly: source.STRIPE_PRICE_ID_YEARLY ?? ''
      }
    },
    email: {
      provider: parseEmailProvider(source.EMAIL_PROVIDER),
      smtpHost: source.SMTP_HOST ?? '',
      smtpPort: Number(source.SMTP_PORT ?? 465),
      smtpSecure: parseBoolean(source.SMTP_SECURE, true),
      smtpUser: source.SMTP_USER ?? '',
      smtpPass: source.SMTP_PASS ?? '',
      from: source.EMAIL_FROM ?? '',
      smtpFrom: source.SMTP_FROM ?? '',
      resendApiKey: source.RESEND_API_KEY ?? ''
    },
    prelaunchRobotCidrs: parseCidrCsv(source.PRELAUNCH_ROBOT_CIDRS),
    supportEmail: source.SUPPORT_EMAIL?.trim() || '',
    adminEmails: parseCsv(source.ADMIN_EMAILS),
    trialDays: parseTrialDays(source.TRIAL_DAYS),
    trialPolicyStartAt: parseOptionalIsoDate(source.TRIAL_POLICY_START_AT),
    revenueCat: {
      webhookSecret: source.REVENUECAT_WEBHOOK_SECRET ?? '',
      secretApiKey: source.REVENUECAT_SECRET_API_KEY ?? '',
      productId:
        source.REVENUECAT_PRODUCT_ID?.trim() ||
        (nodeEnv === 'production' ? '' : 'dispute_basic_monthly'),
      entitlementId:
        source.REVENUECAT_ENTITLEMENT_ID?.trim() ||
        (nodeEnv === 'production' ? '' : 'dispute_basic'),
      allowSandboxEvents: parseBoolean(source.REVENUECAT_ALLOW_SANDBOX_EVENTS, false),
      allowAppleSandboxEvents: parseBoolean(
        source.REVENUECAT_ALLOW_APPLE_SANDBOX_EVENTS,
        false
      )
    },
    socialAuth: {
      googleWebClientId: source.GOOGLE_OAUTH_WEB_CLIENT_ID?.trim() ?? '',
      appleAudiences: parseCsv(source.APPLE_OAUTH_AUDIENCES)
    }
  } as const;
}

function parseEmailProvider(value: string | undefined): 'smtp' | 'resend' {
  return value?.trim().toLowerCase() === 'resend' ? 'resend' : 'smtp';
}

function parseCidrCsv(value: string | undefined): string[] {
  return (value?.trim() || '64.233.160.0/19,66.249.64.0/19,74.125.0.0/16,192.178.0.0/16')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

export const env = createEnv();

export const isProduction = env.nodeEnv === 'production';

function parseStripeBillingMode(value: string | undefined): StripeBillingMode {
  const billingMode = value?.trim() || 'disabled';
  if (stripeBillingModes.includes(billingMode as StripeBillingMode)) {
    return billingMode as StripeBillingMode;
  }

  throw new Error('STRIPE_BILLING_MODE must be one of disabled, test, live');
}

function parseCsv(value: string | undefined): string[] {
  return (value ?? '')
    .split(',')
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
}

function parseTrialDays(value: string | undefined): number {
  const parsed = Number.parseInt(value?.trim() || '30', 10);
  if (!Number.isFinite(parsed) || parsed < 1 || parsed > 365) {
    throw new Error('TRIAL_DAYS must be an integer between 1 and 365');
  }
  return parsed;
}

function parseOptionalIsoDate(value: string | undefined): Date | null {
  const normalized = value?.trim();
  if (!normalized) return null;
  const parsed = new Date(normalized);
  if (Number.isNaN(parsed.getTime())) {
    throw new Error('TRIAL_POLICY_START_AT must be a valid ISO date');
  }
  return parsed;
}

function normalizeServerPublicUrl(value: string | undefined): string {
  const rawUrl = value?.trim() || 'http://127.0.0.1:4000';
  return rawUrl.replace(/\/$/, '');
}

function parseBoolean(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined || value.trim() === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(value.trim().toLowerCase());
}
