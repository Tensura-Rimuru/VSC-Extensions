import * as vscode from 'vscode';
import { GroupStore } from './groupStore';

export const VIEW_ID = 'extensionGroups.view';
const DRAG_MIME = 'application/vnd.code.tree.extensiongroups.view';

export type GroupNode = { kind: 'group'; name: string };
export type UngroupedNode = { kind: 'ungrouped' };
export type ExtensionNode = { kind: 'extension'; id: string; group?: string };
export type Node = GroupNode | UngroupedNode | ExtensionNode;

/** Vom Nutzer installierte Extensions (ohne eingebaute und ohne diese Extension selbst). */
export function installedExtensions(selfId: string): vscode.Extension<unknown>[] {
  return vscode.extensions.all.filter((ext) => {
    if (ext.id.toLowerCase() === selfId.toLowerCase()) {
      return false;
    }
    const pkg = ext.packageJSON as { isBuiltin?: boolean };
    if (pkg.isBuiltin) {
      return false;
    }
    return !ext.extensionUri.fsPath.startsWith(vscode.env.appRoot);
  });
}

export function displayName(ext: vscode.Extension<unknown>): string {
  const pkg = ext.packageJSON as { displayName?: string; name?: string };
  const name = pkg.displayName;
  // Lokalisierte Namen ("%displayName%") lassen sich hier nicht auflösen -> Fallback auf name.
  if (name && !/^%.*%$/.test(name)) {
    return name;
  }
  return pkg.name ?? ext.id;
}

export class GroupTreeProvider
  implements vscode.TreeDataProvider<Node>, vscode.TreeDragAndDropController<Node>, vscode.Disposable
{
  readonly dragMimeTypes = [DRAG_MIME];
  readonly dropMimeTypes = [DRAG_MIME];

  private readonly changeEmitter = new vscode.EventEmitter<Node | undefined | void>();
  readonly onDidChangeTreeData = this.changeEmitter.event;
  private readonly disposables: vscode.Disposable[] = [];

  constructor(
    private readonly store: GroupStore,
    private readonly selfId: string,
  ) {
    this.disposables.push(
      store.onDidChange(() => this.refresh()),
      vscode.extensions.onDidChange(() => this.refresh()),
    );
  }

  refresh(): void {
    this.changeEmitter.fire();
  }

  private extensionsById(): Map<string, vscode.Extension<unknown>> {
    return new Map(installedExtensions(this.selfId).map((e) => [e.id, e]));
  }

  getChildren(element?: Node): Node[] {
    const exts = [...this.extensionsById().values()].sort((a, b) =>
      displayName(a).localeCompare(displayName(b), undefined, { sensitivity: 'base' }),
    );

    if (!element) {
      // Nur Gruppen anzeigen, die mindestens eine installierte Extension enthalten.
      const groups: Node[] = this.store
        .groupsFor(exts.map((e) => e.id))
        .map((name) => ({ kind: 'group', name }));
      if (exts.some((e) => !this.store.getGroup(e.id))) {
        groups.push({ kind: 'ungrouped' });
      }
      return groups;
    }

    if (element.kind === 'group') {
      return exts
        .filter((e) => this.store.getGroup(e.id) === element.name)
        .map((e) => ({ kind: 'extension', id: e.id, group: element.name }));
    }
    if (element.kind === 'ungrouped') {
      return exts.filter((e) => !this.store.getGroup(e.id)).map((e) => ({ kind: 'extension', id: e.id }));
    }
    return [];
  }

  getParent(element: Node): Node | undefined {
    if (element.kind !== 'extension') {
      return undefined;
    }
    return element.group ? { kind: 'group', name: element.group } : { kind: 'ungrouped' };
  }

  getTreeItem(element: Node): vscode.TreeItem {
    if (element.kind === 'group' || element.kind === 'ungrouped') {
      const isGroup = element.kind === 'group';
      const label = isGroup ? element.name : 'Ohne Gruppe';
      const item = new vscode.TreeItem(label, vscode.TreeItemCollapsibleState.Expanded);
      item.id = isGroup ? `group:${element.name}` : 'ungrouped';
      item.contextValue = isGroup ? 'group' : 'ungrouped';
      item.iconPath = new vscode.ThemeIcon(isGroup ? 'folder' : 'inbox');
      item.description = `${this.getChildren(element).length}`;
      return item;
    }

    const ext = this.extensionsById().get(element.id);
    const item = new vscode.TreeItem(ext ? displayName(ext) : element.id, vscode.TreeItemCollapsibleState.None);
    item.id = `ext:${element.id}`;
    item.description = element.id;
    item.contextValue = element.group ? 'extension.grouped' : 'extension.ungrouped';
    item.command = { command: 'extensionGroups.openExtension', title: 'Öffnen', arguments: [element] };

    const pkg = (ext?.packageJSON ?? {}) as { icon?: string; description?: string; version?: string };
    item.iconPath =
      ext && pkg.icon ? vscode.Uri.joinPath(ext.extensionUri, pkg.icon) : new vscode.ThemeIcon('extensions');
    const tooltip = new vscode.MarkdownString(`**${item.label as string}** \`${pkg.version ?? ''}\`\n\n`);
    if (pkg.description && !/^%.*%$/.test(pkg.description)) {
      tooltip.appendText(pkg.description);
    }
    item.tooltip = tooltip;
    return item;
  }

  // --- Drag & Drop ---------------------------------------------------------

  handleDrag(source: readonly Node[], data: vscode.DataTransfer): void {
    const ids = source.filter((n): n is ExtensionNode => n.kind === 'extension').map((n) => n.id);
    if (ids.length) {
      data.set(DRAG_MIME, new vscode.DataTransferItem(ids));
    }
  }

  async handleDrop(target: Node | undefined, data: vscode.DataTransfer): Promise<void> {
    const ids = data.get(DRAG_MIME)?.value as string[] | undefined;
    if (!ids?.length || !target) {
      return;
    }
    const group = target.kind === 'group' ? target.name : target.kind === 'extension' ? target.group : undefined;
    if (group) {
      await this.store.assign(ids, group);
    } else {
      await this.store.unassign(ids);
    }
  }

  dispose(): void {
    this.changeEmitter.dispose();
    this.disposables.forEach((d) => d.dispose());
  }
}
