// Configuration, read lazily so tests can change it. Nothing here has a default for a secret.
const need = (name: string): string => {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is not set`);
  return v;
};

export const env = {
  get isProd(): boolean {
    return process.env.NODE_ENV === 'production' || !!process.env.VERCEL;
  },
  /** Used to key HMACs (recovery codes, IP hashes, webhook checks). At least 32 characters. */
  get secret(): string {
    const s = need('SECRET');
    if (s.length < 32) throw new Error('SECRET must be at least 32 characters');
    return s;
  },
  /** 32 random bytes, base64. Encrypts the two-factor secrets. */
  get mfaKey(): Buffer {
    const k = Buffer.from(need('MFA_KEY'), 'base64');
    if (k.length !== 32) throw new Error('MFA_KEY must be 32 bytes, base64 encoded');
    return k;
  },
  get databaseUrl(): string {
    return need('DATABASE_URL');
  },
  get allowRegister(): boolean {
    return process.env.ALLOW_REGISTER !== '0';
  },
  get hibpEnabled(): boolean {
    return process.env.HIBP_DISABLED !== '1';
  },
  get provider(): 'manual' | 'bkash' {
    return process.env.PAYMENT_PROVIDER === 'bkash' ? 'bkash' : 'manual';
  },
  get cronSecret(): string | undefined {
    return process.env.CRON_SECRET || undefined;
  },
};
