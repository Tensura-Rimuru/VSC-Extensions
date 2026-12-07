# Signature Folding

Ersetzt das Code-Folding von VS Code für **Rust**, **TypeScript** (inkl. TSX)
und **C#**: Gefaltet wird nur der Inhalt zwischen `{` und `}`. Die vollständige
Signatur, die öffnende und die schließende Klammer bleiben sichtbar.

```rust
pub fn foo<T>(
    a: T,
    b: i32,
) -> Result<()> {⋯
}
```

```csharp
public void Foo(int a)
{⋯
}
```

## Was gefaltet wird

- Blöcke in `{ }` und `[ ]` – von der Zeile der öffnenden bis zur Zeile vor der
  schließenden Klammer
- Blockkommentare und aufeinanderfolgende Zeilenkommentare
- Import-Blöcke (`use`, `import`, `using`)
- Regionen (`// #region` … `// #endregion`, in C# `#region`, in Rust auch
  `// region:` … `// endregion`)

Runde Klammern werden bewusst **nicht** gefaltet, damit „Alle falten“ keine
Parameterlisten versteckt.

## Funktionsweise

Die Extension registriert einen eigenen Folding-Provider und setzt ihn über
`editor.defaultFoldingRangeProvider` als Standard für die drei Sprachen, sodass
die Bereiche von rust-analyzer, TypeScript bzw. der C#-Extension nicht
dazwischenfunken. Wer das für eine Sprache nicht möchte, überschreibt die
Einstellung in der eigenen `settings.json`:

```jsonc
"[csharp]": { "editor.defaultFoldingRangeProvider": null }
```

Die Klammern werden mit einem kleinen Lexer gesucht, der Strings, Zeichen,
Kommentare, Template-/interpolierte Strings und Regex-Literale überspringt.

## Entwicklung

```bash
npm install
npm test          # kompiliert und führt die Unit-Tests aus
npm run package   # schreibt die .vsix nach ../../releases/
```
