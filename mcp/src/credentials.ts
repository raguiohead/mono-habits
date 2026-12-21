import fs from 'node:fs';
import path from 'node:path';
import { getCredentialsPath } from './config.js';

export interface StoredCredentials {
  refreshToken: string;
  email?: string;
  uid?: string;
  updatedAt: number;
}

export function loadCredentials(filePath: string = getCredentialsPath()): StoredCredentials | null {
  try {
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw) as Partial<StoredCredentials>;
    if (!parsed || typeof parsed.refreshToken !== 'string' || !parsed.refreshToken.trim()) {
      return null;
    }
    return {
      refreshToken: parsed.refreshToken.trim(),
      ...(typeof parsed.email === 'string' && parsed.email.trim() ? { email: parsed.email.trim() } : {}),
      ...(typeof parsed.uid === 'string' && parsed.uid.trim() ? { uid: parsed.uid.trim() } : {}),
      updatedAt: typeof parsed.updatedAt === 'number' && Number.isFinite(parsed.updatedAt) ? parsed.updatedAt : Date.now()
    };
  } catch {
    return null;
  }
}

export function saveCredentials(creds: StoredCredentials, filePath: string = getCredentialsPath()): void {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const payload = JSON.stringify(
    {
      refreshToken: creds.refreshToken,
      ...(creds.email ? { email: creds.email } : {}),
      ...(creds.uid ? { uid: creds.uid } : {}),
      updatedAt: creds.updatedAt
    },
    null,
    2
  );
  fs.writeFileSync(filePath, payload, { encoding: 'utf8', mode: 0o600 });
  try {
    fs.chmodSync(filePath, 0o600);
  } catch {
    // Em sistemas como Windows, chmod pode ser parcial; ignora sem falhar.
  }
}

export function deleteCredentials(filePath: string = getCredentialsPath()): boolean {
  if (!fs.existsSync(filePath)) return false;
  fs.unlinkSync(filePath);
  return true;
}
