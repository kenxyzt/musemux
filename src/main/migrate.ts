import { cpSync, existsSync, mkdirSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

export type MigrateResult = 'copied' | 'skipped' | 'failed'

/**
 * Migrasi userData dari nama app lama (MuseHub → MuseMux): salin isi folder lama ke folder baru
 * kalau folder baru belum punya vault.json dan folder lama punya.
 * Copy penuh bisa gagal kalau app lama lagi jalan (file partisi terkunci) → fallback: vault + backups aja.
 */
export function migrateLegacyUserData(legacyDir: string, targetDir: string): MigrateResult {
  if (existsSync(join(targetDir, 'vault.json'))) return 'skipped'
  if (!existsSync(join(legacyDir, 'vault.json'))) return 'skipped'
  mkdirSync(targetDir, { recursive: true })
  try {
    for (const name of readdirSync(legacyDir)) {
      cpSync(join(legacyDir, name), join(targetDir, name), { recursive: true, force: true })
    }
    return 'copied'
  } catch (err) {
    try {
      cpSync(join(legacyDir, 'vault.json'), join(targetDir, 'vault.json'), { force: true })
      if (existsSync(join(legacyDir, 'backups'))) {
        cpSync(join(legacyDir, 'backups'), join(targetDir, 'backups'), { recursive: true, force: true })
      }
      console.warn('[migrasi] copy penuh gagal, vault + backups aja:', err instanceof Error ? err.message : String(err))
      return 'copied'
    } catch {
      return 'failed'
    }
  }
}
