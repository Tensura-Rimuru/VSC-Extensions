import * as vscode from 'vscode';
import { computeFolds, FoldKind, Language } from './folding';

/** VS-Code-Sprach-ID → Lexer-Variante. */
const LANGUAGES: Record<string, Language> = {
  rust: 'rust',
  typescript: 'typescript',
  typescriptreact: 'typescript',
  csharp: 'csharp',
};

const KINDS: Record<FoldKind, vscode.FoldingRangeKind> = {
  comment: vscode.FoldingRangeKind.Comment,
  imports: vscode.FoldingRangeKind.Imports,
  region: vscode.FoldingRangeKind.Region,
};

export function activate(context: vscode.ExtensionContext): void {
  const provider: vscode.FoldingRangeProvider = {
    provideFoldingRanges: (document) =>
      computeFolds(document.getText(), LANGUAGES[document.languageId]).map(
        (fold) => new vscode.FoldingRange(fold.start, fold.end, fold.kind && KINDS[fold.kind]),
      ),
  };
  const selector = Object.keys(LANGUAGES).map((language) => ({ language }));
  context.subscriptions.push(vscode.languages.registerFoldingRangeProvider(selector, provider));
}

export function deactivate(): void {}
