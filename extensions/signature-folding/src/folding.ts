/**
 * Berechnet Faltbereiche für Sprachen mit geschweiften Klammern.
 *
 * Ein Block wird ab der Zeile mit der öffnenden Klammer bis zur Zeile *vor*
 * der schließenden Klammer gefaltet. Dadurch bleibt alles vor der `{`-Zeile
 * (z. B. eine mehrzeilige Signatur) sowie die `}`-Zeile sichtbar.
 *
 * Bewusst ohne `vscode`-Import, damit das Modul mit `node --test` prüfbar ist.
 */

export type Language = 'rust' | 'typescript' | 'csharp';
export type FoldKind = 'comment' | 'imports' | 'region';

/** Zeilennummern sind 0-basiert; `start` bleibt sichtbar, bis `end` wird versteckt. */
export interface Fold {
  start: number;
  end: number;
  kind?: FoldKind;
}

/** Aufeinanderfolgende Zeilenkommentare bzw. Import-Anweisungen. */
interface Run {
  start: number;
  end: number;
  items: number;
}

interface OpenBracket {
  char: string;
  line: number;
}

const OPENER_OF: Record<string, string> = { '}': '{', ']': '[' };

/**
 * Woran eine Import-Anweisung erkannt wird: `prefix` muss auf den Zeilenanfang
 * vor dem Schlüsselwort passen, `statement` (sticky) ab dem Schlüsselwort.
 */
const IMPORT: Record<Language, { prefix: RegExp; statement: RegExp }> = {
  rust: { prefix: /^\s*(?:pub(?:\s*\([^)]*\))?\s+)?$/, statement: /use\b/y },
  // Nicht das dynamische `import(…)` und nicht `import.meta`.
  typescript: { prefix: /^\s*$/, statement: /import\b(?!\s*[(.])/y },
  // Nur using-Direktiven, nicht `using (…)` oder `using var x = …;`.
  csharp: {
    prefix: /^\s*(?:global\s+)?$/,
    statement: /using\s+(?:static\s+)?(?:\w+\s*=\s*)?[\w.:<>,?[\] \t]+;/y,
  },
};

/** Nach diesen Tokens beginnt ein `/` in TypeScript ein Regex-Literal statt einer Division. */
const REGEX_PRECEDING_PUNCTUATION = '(,=:[!&|?{;+-*%~^';
const REGEX_PRECEDING_KEYWORDS = new Set([
  'return', 'typeof', 'instanceof', 'in', 'of', 'new', 'delete', 'void', 'throw', 'case', 'do', 'else', 'yield', 'await', '=>',
]);

const WORD = /[\w$]+/y;
const REGION_MARKER = /^\s*(?:#region\b|region:)|^\s*#?(endregion)\b/;
const CSHARP_DIRECTIVE = /^#\s*(\w+)/;
const BLOCK_COMMENT_DELIMITER = /\/\*|\*\//g;
const RUST_RAW_STRING_PREFIX = /^(?:r|br|cr)$/;

export function computeFolds(text: string, language: Language): Fold[] {
  return new Scanner(text, language).run();
}

class Scanner {
  private pos = 0;

  // Zeilenzähler; läuft `pos` hinterher und wird in `currentLine()` nachgezogen.
  private line = 0;
  private lineStart = 0;
  private lineEnd: number;

  /** Zuletzt gelesenes Code-Token, nur zur Regex/Division-Unterscheidung. */
  private lastToken = '';

  /** Pro Startzeile höchstens ein Bereich – VS Code erlaubt nicht mehr. */
  private readonly folds = new Map<number, Fold>();
  private readonly regionStarts: number[] = [];
  private readonly runs: Partial<Record<FoldKind, Run>> = {};

  constructor(
    private readonly text: string,
    private readonly language: Language,
  ) {
    this.lineEnd = this.findLineEnd(0);
  }

  run(): Fold[] {
    this.scanCode(false);
    this.flushRun('comment');
    this.flushRun('imports');
    return [...this.folds.values()].sort((a, b) => a.start - b.start);
  }

  // --- Zeilen & Ergebnisse -------------------------------------------------

  private findLineEnd(from: number): number {
    const newline = this.text.indexOf('\n', from);
    return newline === -1 ? this.text.length : newline;
  }

  /** Zeile von `pos`. Setzt voraus, dass `pos` nur vorwärts läuft. */
  private currentLine(): number {
    while (this.lineEnd < this.pos) {
      this.line++;
      this.lineStart = this.lineEnd + 1;
      this.lineEnd = this.findLineEnd(this.lineStart);
    }
    return this.line;
  }

  /** Text der aktuellen Zeile vor `pos`. */
  private linePrefix(): string {
    this.currentLine();
    return this.text.slice(this.lineStart, this.pos);
  }

  private addFold(start: number, end: number, kind?: FoldKind): void {
    if (end <= start) {
      return;
    }
    const existing = this.folds.get(start);
    if (!existing || existing.end < end) {
      this.folds.set(start, { start, end, kind });
    }
  }

  /** Hängt die Zeilen an den direkt davor endenden Lauf an oder beginnt einen neuen. */
  private extendRun(kind: FoldKind, start: number, end: number): void {
    const run = this.runs[kind];
    if (run && start === run.end + 1) {
      run.end = end;
      run.items++;
      return;
    }
    this.flushRun(kind);
    this.runs[kind] = { start, end, items: 1 };
  }

  /**
   * Ein einzelner mehrzeiliger Eintrag bildet keinen Lauf: Bei einem Import
   * soll dann der Klammerbereich gelten, der die `}`-Zeile sichtbar lässt.
   */
  private flushRun(kind: FoldKind): void {
    const run = this.runs[kind];
    if (run && run.items > 1) {
      this.addFold(run.start, run.end, kind);
    }
  }

  private markRegion(line: number, isEnd: boolean): void {
    if (!isEnd) {
      this.regionStarts.push(line);
      return;
    }
    const start = this.regionStarts.pop();
    if (start !== undefined) {
      this.addFold(start, line, 'region');
    }
  }

  // --- Code ----------------------------------------------------------------

  /**
   * Liest Code bis zum Dateiende – oder, innerhalb einer String-Interpolation
   * (`inHole`), bis zur `}`, die die Interpolation schließt.
   */
  private scanCode(inHole: boolean): void {
    const { text, language } = this;
    const stack: OpenBracket[] = [];
    /** Klammerstand je offenem C#-`#if`, um ihn in `#else`-Zweigen wiederherzustellen. */
    const conditionals: OpenBracket[][] = [];
    let word: string | undefined;
    let importLine: number | undefined;
    let importDepth = 0;

    const endImport = (): void => {
      if (importLine !== undefined) {
        this.extendRun('imports', importLine, this.currentLine());
        importLine = undefined;
      }
    };

    while (this.pos < text.length) {
      const char = text[this.pos];
      const next = text[this.pos + 1];

      if (char === '\n') {
        if (stack.length === importDepth) {
          endImport();
        }
        this.pos++;
      } else if (char === ' ' || char === '\t' || char === '\r') {
        this.pos++;
      } else if (char === '/' && next === '/') {
        this.lineComment();
      } else if (char === '/' && next === '*') {
        this.blockComment();
      } else if (this.literal(char)) {
        this.lastToken = '"';
      } else if (char === '#' && language === 'csharp' && this.linePrefix().trim() === '') {
        this.csharpDirective(stack, conditionals);
      } else if ((word = this.peekWord()) !== undefined) {
        const startsImport = !inHole && importLine === undefined && this.atImportStatement();
        this.pos += word.length;
        if (language === 'rust' && RUST_RAW_STRING_PREFIX.test(word) && this.rustRawString()) {
          this.lastToken = '"';
          continue;
        }
        if (startsImport) {
          importLine = this.currentLine();
          importDepth = stack.length;
        }
        this.lastToken = word;
      } else if (char === '{' || char === '[') {
        stack.push({ char, line: this.currentLine() });
        this.lastToken = char;
        this.pos++;
      } else if (char === '}' || char === ']') {
        const index = findLastOpener(stack, OPENER_OF[char]);
        if (index === -1 && char === '}' && inHole) {
          this.pos++;
          return;
        }
        if (index !== -1) {
          // Nicht geschlossene Klammern darüber verwerfen (fehlerhafter Code).
          const opener = stack[index];
          stack.length = index;
          this.addFold(opener.line, this.currentLine() - 1);
        }
        this.lastToken = char;
        this.pos++;
      } else {
        this.lastToken = char === '>' && this.lastToken === '=' ? '=>' : char;
        this.pos++;
      }
    }
    endImport();
  }

  /** Das an `pos` beginnende Wort, ohne es zu verbrauchen. */
  private peekWord(): string | undefined {
    WORD.lastIndex = this.pos;
    return WORD.exec(this.text)?.[0];
  }

  /** Beginnt an `pos` eine Import-Anweisung? */
  private atImportStatement(): boolean {
    const { prefix, statement } = IMPORT[this.language];
    statement.lastIndex = this.pos;
    return statement.test(this.text) && prefix.test(this.linePrefix());
  }

  // --- Kommentare ----------------------------------------------------------

  private lineComment(): void {
    const line = this.currentLine();
    const standalone = this.linePrefix().trim() === '';
    const body = this.text.slice(this.pos + 2, this.lineEnd);
    this.pos = this.lineEnd;

    const marker = REGION_MARKER.exec(body);
    if (marker) {
      this.markRegion(line, marker[1] !== undefined);
    } else if (standalone) {
      this.extendRun('comment', line, line);
    }
  }

  private blockComment(): void {
    const startLine = this.currentLine();
    const delimiter = BLOCK_COMMENT_DELIMITER;
    delimiter.lastIndex = this.pos + 2;
    let depth = 1;
    this.pos = this.text.length;
    for (let match; depth > 0 && (match = delimiter.exec(this.text)); ) {
      if (match[0] === '*/') {
        depth--;
      } else if (this.language === 'rust') {
        depth++; // nur Rust erlaubt verschachtelte Blockkommentare
      }
      if (depth === 0) {
        this.pos = delimiter.lastIndex;
      }
    }
    this.addFold(startLine, this.currentLine(), 'comment');
  }

  /**
   * Präprozessor-Zeile. `#region`/`#endregion` ergeben einen Bereich. Jeder
   * Zweig von `#if … #else … #endif` beginnt mit dem Klammerstand von `#if`,
   * weil alternative Zweige oft dieselbe Klammer ein zweites Mal öffnen.
   */
  private csharpDirective(stack: OpenBracket[], conditionals: OpenBracket[][]): void {
    const line = this.currentLine();
    const name = CSHARP_DIRECTIVE.exec(this.text.slice(this.pos, this.lineEnd))?.[1];
    this.pos = this.lineEnd;
    if (name === 'region' || name === 'endregion') {
      this.markRegion(line, name === 'endregion');
    } else if (name === 'if') {
      conditionals.push([...stack]);
    } else if (name === 'else' || name === 'elif') {
      stack.splice(0, stack.length, ...(conditionals.at(-1) ?? stack));
    } else if (name === 'endif') {
      conditionals.pop();
    }
  }

  // --- Literale ------------------------------------------------------------

  /** Überspringt ein an `pos` beginnendes Literal; false, wenn dort keines steht. */
  private literal(char: string): boolean {
    const typescript = this.language === 'typescript';
    if (char === '"') {
      this.stringLiteral();
    } else if (char === "'") {
      this.quoteLiteral();
    } else if (char === '`' && typescript) {
      this.skipQuoted('`', true, true);
    } else if (char === '/' && typescript && this.regexAllowed()) {
      this.regexLiteral();
    } else {
      return false;
    }
    return true;
  }

  /**
   * Überspringt ein Literal mit Backslash-Escapes; `pos` steht auf dem
   * öffnenden Zeichen. Einzeilige Literale müssen in ihrer Zeile enden.
   * `interpolated`: `${…}` enthält Code (Template-Literal).
   */
  private skipQuoted(quote: string, multiline: boolean, interpolated = false): void {
    const { text } = this;
    const afterQuote = ++this.pos;
    while (this.pos < text.length) {
      const char = text[this.pos];
      if (char === '\\') {
        this.pos += 2;
      } else if (char === quote) {
        this.pos++;
        return;
      } else if (char === '\n' && !multiline) {
        // Kein Literal, sondern z. B. ein Apostroph im JSX-Text: als Code weiterlesen.
        this.pos = afterQuote;
        return;
      } else if (interpolated && char === '$' && text[this.pos + 1] === '{') {
        this.pos += 2;
        this.scanCode(true);
      } else {
        this.pos++;
      }
    }
  }

  private stringLiteral(): void {
    if (this.language === 'csharp') {
      this.csharpString();
    } else {
      this.skipQuoted('"', this.language === 'rust');
    }
  }

  private quoteLiteral(): void {
    const { text, pos } = this;
    if (this.language !== 'rust' || text[pos + 1] === '\\') {
      this.skipQuoted("'", false);
      return;
    }
    // Rust: 'x' ist ein Zeichen, 'a (ohne schließendes ') eine Lifetime.
    const width = (text.codePointAt(pos + 1) ?? 0) > 0xffff ? 2 : 1;
    this.pos += text[pos + 1 + width] === "'" ? width + 2 : 1;
  }

  /** r"…", r#"…"#, br##"…"## – `pos` steht hinter dem Präfix. Liefert false bei `r#ident`. */
  private rustRawString(): boolean {
    const { text } = this;
    const hashes = this.runLength('#');
    if (text[this.pos + hashes] !== '"') {
      return false;
    }
    const end = text.indexOf('"' + '#'.repeat(hashes), this.pos + hashes + 1);
    this.pos = end === -1 ? text.length : end + hashes + 1;
    return true;
  }

  private regexAllowed(): boolean {
    const token = this.lastToken;
    return token === '' || (token.length === 1 ? REGEX_PRECEDING_PUNCTUATION.includes(token) : REGEX_PRECEDING_KEYWORDS.has(token));
  }

  /** Endet spätestens am Zeilenende, damit eine Fehlklassifikation (z. B. JSX) lokal bleibt. */
  private regexLiteral(): void {
    const { text } = this;
    let inClass = false;
    this.pos++;
    while (this.pos < text.length) {
      const char = text[this.pos];
      if (char === '\n') {
        return;
      }
      if (char === '\\') {
        this.pos += 2;
        continue;
      }
      this.pos++;
      if (char === '/' && !inClass) {
        return;
      }
      if (char === '[' || char === ']') {
        inClass = char === '[';
      }
    }
  }

  /** "…", @"…", $"…{x}…", $@"…" und Raw-Strings ("""…""", $$"""…{{x}}…"""). */
  private csharpString(): void {
    const { text } = this;
    let dollars = 0;
    let verbatim = false;
    for (let i = this.pos - 1; i >= 0 && (text[i] === '$' || text[i] === '@'); i--) {
      if (text[i] === '$') {
        dollars++;
      } else {
        verbatim = true;
      }
    }
    const quotes = this.runLength('"');
    if (quotes >= 3 && !verbatim) {
      this.pos += quotes;
      this.csharpRawString(quotes, dollars);
      return;
    }

    this.pos++;
    while (this.pos < text.length) {
      const char = text[this.pos];
      const next = text[this.pos + 1];
      if (char === '\\' && !verbatim) {
        this.pos += 2;
      } else if (char === '"') {
        if (verbatim && next === '"') {
          this.pos += 2;
          continue;
        }
        this.pos++;
        return;
      } else if (char === '\n' && !verbatim) {
        return;
      } else if (char === '{' && dollars > 0) {
        if (next === '{') {
          this.pos += 2;
        } else {
          this.pos++;
          this.scanCode(true);
        }
      } else {
        this.pos++;
      }
    }
  }

  private csharpRawString(quotes: number, dollars: number): void {
    const { text } = this;
    while (this.pos < text.length) {
      const char = text[this.pos];
      if (char === '"') {
        const run = this.runLength('"');
        this.pos += run;
        if (run >= quotes) {
          return;
        }
      } else if (char === '{' && dollars > 0) {
        const run = this.runLength('{');
        this.pos += run;
        if (run >= dollars) {
          this.scanCode(true);
          // scanCode hat die erste `}` verbraucht; der Rest des Begrenzers folgt.
          this.pos += Math.min(dollars - 1, this.runLength('}'));
        }
      } else {
        this.pos++;
      }
    }
  }

  /** Anzahl aufeinanderfolgender `char` ab `pos`. */
  private runLength(char: string): number {
    let length = 0;
    while (this.text[this.pos + length] === char) {
      length++;
    }
    return length;
  }
}

function findLastOpener(stack: readonly OpenBracket[], char: string): number {
  for (let i = stack.length - 1; i >= 0; i--) {
    if (stack[i].char === char) {
      return i;
    }
  }
  return -1;
}
