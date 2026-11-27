import * as vscode from 'vscode';

const STORAGE_KEY = 'extensionGroups.assignments';

/**
 * Speichert, welche Extension in welcher Gruppe liegt (Extension-ID -> Gruppenname).
 *
 * Gruppen werden nicht separat gespeichert: Eine Gruppe existiert genau dann,
 * wenn mindestens eine Extension ihr zugeordnet ist. Wird die letzte Extension
 * entfernt oder verschoben, verschwindet die Gruppe automatisch.
 */
export class GroupStore {
  private readonly changeEmitter = new vscode.EventEmitter<void>();
  readonly onDidChange = this.changeEmitter.event;

  constructor(private readonly state: vscode.Memento & { setKeysForSync(keys: readonly string[]): void }) {
    // Zuordnungen per Settings Sync zwischen Rechnern teilen.
    state.setKeysForSync([STORAGE_KEY]);
  }

  private get assignments(): Record<string, string> {
    return this.state.get<Record<string, string>>(STORAGE_KEY, {});
  }

  getGroup(extensionId: string): string | undefined {
    return this.assignments[extensionId.toLowerCase()];
  }

  /** Alle Gruppen, die mindestens eine der übergebenen Extensions enthalten. */
  groupsFor(extensionIds: readonly string[]): string[] {
    const names = new Set<string>();
    for (const id of extensionIds) {
      const group = this.getGroup(id);
      if (group) {
        names.add(group);
      }
    }
    return [...names].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
  }

  /**
   * Findet eine bestehende Gruppe unabhängig von Groß-/Kleinschreibung,
   * damit "rust" und "Rust" nicht zu zwei Gruppen werden.
   */
  private canonicalName(name: string): string {
    const wanted = name.trim();
    const existing = Object.values(this.assignments).find(
      (g) => g.localeCompare(wanted, undefined, { sensitivity: 'base' }) === 0,
    );
    return existing ?? wanted;
  }

  async assign(extensionIds: readonly string[], groupName: string): Promise<void> {
    const name = this.canonicalName(groupName);
    if (!name) {
      return;
    }
    const next = { ...this.assignments };
    for (const id of extensionIds) {
      next[id.toLowerCase()] = name;
    }
    await this.save(next);
  }

  async unassign(extensionIds: readonly string[]): Promise<void> {
    const next = { ...this.assignments };
    for (const id of extensionIds) {
      delete next[id.toLowerCase()];
    }
    await this.save(next);
  }

  /** Benennt eine Gruppe um. Existiert der neue Name bereits, werden beide zusammengeführt. */
  async rename(oldName: string, newName: string): Promise<void> {
    const target = this.canonicalName(newName);
    if (!target) {
      return;
    }
    const next: Record<string, string> = {};
    for (const [id, group] of Object.entries(this.assignments)) {
      next[id] = group === oldName ? target : group;
    }
    await this.save(next);
  }

  private async save(next: Record<string, string>): Promise<void> {
    await this.state.update(STORAGE_KEY, next);
    this.changeEmitter.fire();
  }

  dispose(): void {
    this.changeEmitter.dispose();
  }
}
