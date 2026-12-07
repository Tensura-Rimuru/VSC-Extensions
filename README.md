# VSC-Extensions

Sammlung persönlicher Visual Studio Code Extensions.

## Aufbau

```text
VSC-Extensions/
├── .vscode/               # Launch- und Build-Tasks für alle Extensions
├── extensions/            # Quellcode, ein Unterordner pro Extension
│   ├── extension-groups/
│   └── signature-folding/
├── releases/              # fertige .vsix-Pakete (versioniert)
└── tsconfig.base.json     # gemeinsame TypeScript-Einstellungen
```

## Extensions

| Extension | Beschreibung |
|-----------|--------------|
| [extension-groups](extensions/extension-groups) | Gruppiert installierte Extensions nach Zweck. |
| [signature-folding](extensions/signature-folding) | Faltet nur den Inhalt zwischen `{` und `}` – Signatur und Klammern bleiben sichtbar (Rust, TypeScript, C#). |

## Neue Version bauen

```bash
cd extensions/<name>
npm install
npm run package        # schreibt <name>-<version>.vsix nach releases/
```

Vorher die `version` in der `package.json` der Extension erhöhen, damit die
alte `.vsix` nicht überschrieben wird.

## Installieren

```bash
code --install-extension releases/<name>-<version>.vsix
```

## Neue Extension hinzufügen

1. Ordner unter `extensions/` anlegen.
2. Im `package`-Script der `package.json` `--out ../../releases/` an
   `vsce package` anhängen.
3. `tsconfig.json` von `../../tsconfig.base.json` erben lassen
   (`"extends"`), nur `outDir`, `rootDir` und `include` selbst setzen.
4. In `.vscode/launch.json` und `.vscode/tasks.json` im Root je einen Eintrag
   für die neue Extension ergänzen (vorhandenen kopieren, Namen/Pfad ändern).

Zum Debuggen das Repo-Root in VS Code öffnen, F5 drücken und im Debug-Menü
die Extension auswählen.
