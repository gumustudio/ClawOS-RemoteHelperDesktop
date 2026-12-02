import fs from 'fs/promises';
import path from 'path';

export async function writePrivateFile(filePath: string, contents: string): Promise<void> {
  const directory = path.dirname(filePath);
  await fs.mkdir(directory, { recursive: true, mode: 0o700 });
  await fs.chmod(directory, 0o700);
  await fs.writeFile(filePath, contents, { encoding: 'utf8', mode: 0o600 });
  await fs.chmod(filePath, 0o600);
}

export async function enforcePrivateFilePermissions(filePath: string): Promise<void> {
  const directory = path.dirname(filePath);
  await fs.chmod(directory, 0o700);
  await fs.chmod(filePath, 0o600);
}
