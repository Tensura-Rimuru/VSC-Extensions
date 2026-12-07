import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { computeFolds, Fold, Language } from '../folding';

/** Faltbereiche als kompakte Strings, z. B. "3-5" oder "0-2:comment". */
function folds(language: Language, lines: string[]): string[] {
  return computeFolds(lines.join('\n'), language).map((f: Fold) => `${f.start}-${f.end}${f.kind ? ':' + f.kind : ''}`);
}

test('Rust: mehrzeilige Signatur bleibt sichtbar', () => {
  assert.deepEqual(
    folds('rust', [
      'pub fn foo<T>(', // 0
      '    a: T,', //       1
      '    b: i32,', //     2
      ') -> Result<()> {', // 3
      '    body();', //     4
      '    more();', //     5
      '}', //               6
    ]),
    ['3-5'],
  );
});

test('C#: Allman-Stil faltet ab der Klammerzeile', () => {
  assert.deepEqual(
    folds('csharp', [
      'class A', //                   0
      '{', //                         1
      '    public void Foo(int a)', // 2
      '    {', //                     3
      '        Bar();', //            4
      '    }', //                     5
      '}', //                         6
    ]),
    ['1-5', '3-4'],
  );
});

test('TypeScript: K&R-Stil und else-Ketten', () => {
  assert.deepEqual(
    folds('typescript', [
      'function f(a: number) {', // 0
      '  if (a) {', //              1
      '    x();', //                2
      '  } else {', //              3
      '    y();', //                4
      '  }', //                     5
      '}', //                       6
    ]),
    ['0-5', '1-2', '3-4'],
  );
});

test('leere und einzeilige Blöcke ergeben keinen Bereich', () => {
  assert.deepEqual(folds('typescript', ['function f() {', '}', 'const o = { a: 1 };']), []);
});

test('mehrere öffnende Klammern in einer Zeile: der größte Bereich gewinnt', () => {
  assert.deepEqual(folds('typescript', ['foo({', '  a,', '}, [', '  b,', ']);']), ['0-1', '2-3']);
  assert.deepEqual(folds('typescript', ['const x = [{', '  a,', '}, {', '  b,', '}', '];']), ['0-4', '2-3']);
});

test('Klammern in Strings, Zeichen und Kommentaren zählen nicht', () => {
  assert.deepEqual(
    folds('rust', [
      'fn f<\'a>(s: &\'a str) {', // 0
      '    let a = "{";', //        1
      "    let b = '{';", //        2
      '    let c = r#"{"#;', //     3
      '    // {', //                4
      '    /* { /* { */ { */', //   5
      "    let d = '\\'';", //      6
      '}', //                       7
    ]),
    ['0-6'],
  );
  assert.deepEqual(
    folds('typescript', [
      'function f() {', //             0
      "  const a = '{' + \"{\";", //   1
      '  const r = /[/{]\\//g;', //    2
      '  const d = a / 2; // {', //    3
      '}', //                          4
    ]),
    ['0-3'],
  );
});

test('TypeScript: Template-Literale mit verschachteltem Code', () => {
  assert.deepEqual(
    folds('typescript', [
      'const s = `{ ${xs.map((x) => {', // 0
      '  return `}${x}`;', //              1
      '})} {`;', //                        2
      'function g() {', //                 3
      '  h();', //                         4
      '}', //                              5
    ]),
    ['0-1', '3-4'],
  );
});

test('C#: interpolierte, Verbatim- und Raw-Strings', () => {
  assert.deepEqual(
    folds('csharp', [
      'void F()', //                               0
      '{', //                                      1
      '    var a = $"{{ {d["k"]} }}";', //         2
      '    var b = @"{ "" {', //                   3
      '        {";', //                            4
      '    var c = """', //                        5
      '        { "x" {', //                        6
      '        """;', //                           7
      '    var e = $$"""{ {{d["}"]}} {""";', //    8
      "    var f = '{';", //                       9
      '}', //                                      10
    ]),
    ['1-9'],
  );
});

test('Kommentarblöcke', () => {
  assert.deepEqual(
    folds('rust', [
      '/// Doku', //    0
      '/// mehr', //    1
      'fn f() {}', //   2
      '/*', //          3
      ' * Block', //    4
      ' */', //         5
      'let x = 1; // a', // 6
      '// einzeln', //  7
    ]),
    ['0-1:comment', '3-5:comment'],
  );
});

test('Import-Blöcke', () => {
  assert.deepEqual(folds('typescript', ["import a from 'a';", 'import {', '  b,', "} from 'b';", '', 'f();']), ['0-3:imports', '1-2']);
  assert.deepEqual(folds('rust', ['use a::b;', 'pub use c::{', '    d,', '};', 'pub(crate) use e;', 'fn f() {}']), ['0-4:imports', '1-2']);
  assert.deepEqual(
    folds('csharp', ['using System;', 'using static System.Math;', '', 'using (var x = F())', '{', '    G();', '}']),
    ['0-1:imports', '4-5'],
  );
});

test('Regionen', () => {
  assert.deepEqual(folds('typescript', ['// #region A', 'a();', '//#region B', 'b();', '// #endregion', '// #endregion']), [
    '0-5:region',
    '2-4:region',
  ]);
  assert.deepEqual(folds('csharp', ['#region A', 'int a;', '#endregion', '#if DEBUG', '#endif']), ['0-2:region']);
  assert.deepEqual(folds('rust', ['// region: A', 'a();', '// endregion']), ['0-2:region']);
});

test('TSX: Apostroph im JSX-Text', () => {
  assert.deepEqual(
    folds('typescript', [
      'function A() {', //                         0
      '  return (', //                             1
      "    <p>Don't show {xs.map((x) => (", //     2
      '      <b>{x}</b>', //                       3
      '    ))}</p>', //                            4
      '  );', //                                   5
      '}', //                                      6
    ]),
    ['0-5', '2-3'],
  );
});

test('TypeScript: Regex nach Pfeil', () => {
  assert.deepEqual(folds('typescript', ['function f() {', "  return xs.filter((s) => /['{]/.test(s));", '}']), ['0-1']);
});

test('dynamischer Import und einzelner mehrzeiliger Import behalten den Klammerbereich', () => {
  assert.deepEqual(folds('typescript', ['import("./x").then((m) => {', '  m.run();', '});', 'next();']), ['0-1']);
  assert.deepEqual(folds('rust', ['use std::{', '    fmt,', '    io,', '};', 'fn main() {}']), ['0-2']);
});

test('C#: using-Deklarationen sind keine Importe', () => {
  assert.deepEqual(
    folds('csharp', ['global using System;', 'using L = System.Collections.Generic.List<int>;', '', 'using var a = x;', 'using var b = y;']),
    ['0-1:imports'],
  );
});

test('C#: #if/#else-Zweige öffnen dieselbe Klammer', () => {
  assert.deepEqual(
    folds('csharp', [
      'void F() {', //   0
      '#if A', //        1
      '  if (a) {', //   2
      '#elif B', //      3
      '  if (b) {', //   4
      '#else', //        5
      '  if (c) { var o = new {', // 6
      '  };', //         7
      '#endif', //       8
      '    G();', //     9
      '  }', //          10
      '}', //            11
    ]),
    ['0-10', '6-9'],
  );
});

test('fehlerhafter Code führt nicht zum Absturz', () => {
  assert.deepEqual(folds('typescript', ['}', 'function f() {', '  [', '  x();', '}', '`${']), ['1-3']);
  assert.deepEqual(folds('rust', ['fn f() {', '  /* offen']), []);
  assert.deepEqual(folds('csharp', ['var s = $"{', '"""']), []);
});

test('CRLF-Zeilenenden', () => {
  assert.deepEqual(computeFolds('void F()\r\n{\r\n    G();\r\n}\r\n', 'csharp'), [{ start: 1, end: 2, kind: undefined }]);
});
