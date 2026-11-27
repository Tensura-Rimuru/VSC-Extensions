import * as vscode from 'vscode';
import { GroupStore } from './groupStore';
import { displayName, ExtensionNode, GroupTreeProvider, installedExtensions, Node, VIEW_ID } from './treeProvider';

export function activate(context: vscode.ExtensionContext): void {
  const selfId = context.extension.id;
  const store = new GroupStore(context.globalState);
  const provider = new GroupTreeProvider(store, selfId);

  const view = vscode.window.createTreeView(VIEW_ID, {
    treeDataProvider: provider,
    dragAndDropController: provider,
    canSelectMany: true,
    showCollapseAll: true,
  });

  /** Extensions aus dem angeklickten Element bzw. der Mehrfachauswahl ermitteln. */
  const selectedExtensionIds = (node?: Node, selection?: readonly Node[]): string[] => {
    const nodes = selection?.length ? selection : node ? [node] : view.selection;
    return nodes.filter((n): n is ExtensionNode => n.kind === 'extension').map((n) => n.id);
  };

  const validateGroupName = (value: string) => (value.trim() ? undefined : 'Der Gruppenname darf nicht leer sein.');

  const askForGroup = async (currentGroup: string | undefined): Promise<string | undefined> => {
    const exts = installedExtensions(selfId).map((e) => e.id);
    const NEW = '$(add) Neue Gruppe…';
    const items: vscode.QuickPickItem[] = [
      { label: NEW, alwaysShow: true },
      ...store
        .groupsFor(exts)
        .filter((g) => g !== currentGroup)
        .map((g) => ({ label: g, iconPath: new vscode.ThemeIcon('folder') })),
    ];

    const picked = await vscode.window.showQuickPick(items, {
      title: 'In Gruppe verschieben',
      placeHolder: 'Gruppe wählen oder neue anlegen',
    });
    if (!picked) {
      return undefined;
    }
    if (picked.label !== NEW) {
      return picked.label;
    }
    return vscode.window.showInputBox({
      title: 'Neue Gruppe',
      prompt: 'Name der neuen Gruppe',
      validateInput: validateGroupName,
    });
  };

  context.subscriptions.push(
    store,
    provider,
    view,

    vscode.commands.registerCommand('extensionGroups.moveToGroup', async (node?: Node, selection?: Node[]) => {
      let ids = selectedExtensionIds(node, selection);

      // Aus der Befehlspalette ohne Auswahl: Extension(s) per QuickPick wählen.
      if (!ids.length) {
        const picked = await vscode.window.showQuickPick(
          installedExtensions(selfId)
            .map((e) => ({
              label: displayName(e),
              description: e.id,
              detail: store.getGroup(e.id) ? `Gruppe: ${store.getGroup(e.id)}` : undefined,
              id: e.id,
            }))
            .sort((a, b) => a.label.localeCompare(b.label)),
          { title: 'Extensions auswählen', canPickMany: true, matchOnDescription: true },
        );
        ids = picked?.map((p) => p.id) ?? [];
      }
      if (!ids.length) {
        return;
      }

      const groups = new Set(ids.map((id) => store.getGroup(id)));
      const current = groups.size === 1 ? [...groups][0] : undefined;
      const group = await askForGroup(current);
      if (group?.trim()) {
        await store.assign(ids, group);
      }
    }),

    vscode.commands.registerCommand('extensionGroups.removeFromGroup', async (node?: Node, selection?: Node[]) => {
      const ids = selectedExtensionIds(node, selection);
      if (ids.length) {
        await store.unassign(ids);
      }
    }),

    vscode.commands.registerCommand('extensionGroups.renameGroup', async (node?: Node) => {
      if (node?.kind !== 'group') {
        return;
      }
      const newName = await vscode.window.showInputBox({
        title: 'Gruppe umbenennen',
        value: node.name,
        prompt: 'Existiert der Name bereits, werden die Gruppen zusammengeführt.',
        validateInput: validateGroupName,
      });
      if (newName?.trim() && newName.trim() !== node.name) {
        await store.rename(node.name, newName);
      }
    }),

    vscode.commands.registerCommand('extensionGroups.openExtension', async (node?: Node) => {
      if (node?.kind === 'extension') {
        await vscode.commands.executeCommand('extension.open', node.id);
      }
    }),

    vscode.commands.registerCommand('extensionGroups.refresh', () => provider.refresh()),

    vscode.commands.registerCommand('extensionGroups.moveViewToExtensions', () => moveViewToExtensions()),
  );

  // Beim ersten Start die Ansicht einmalig in den Extensions-Reiter verschieben.
  // Danach merkt sich VS Code den Platz selbst; verschiebt der Nutzer sie woandershin, bleibt sie dort.
  if (!context.globalState.get<boolean>(MOVED_FLAG)) {
    void moveViewToExtensions().then(async (ok) => {
      if (ok) {
        await context.globalState.update(MOVED_FLAG, true);
      }
    });
  }
}

const MOVED_FLAG = 'extensionGroups.viewMovedToExtensions';

/**
 * VS Code erlaubt im Manifest keine Views im Extensions-Reiter. Die Ansicht wird daher
 * im Explorer angemeldet und über den eingebauten Befehl "vscode.moveViews" verschoben.
 */
async function moveViewToExtensions(): Promise<boolean> {
  try {
    await vscode.commands.executeCommand('vscode.moveViews', {
      viewIds: [VIEW_ID],
      destinationId: 'workbench.view.extensions',
    });
    return true;
  } catch {
    return false;
  }
}

export function deactivate(): void {}
