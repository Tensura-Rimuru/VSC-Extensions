# Extension Groups

Gruppiert deine installierten VS-Code-Extensions nach Zweck.

## Bedienung

- Die Ansicht **Extension-Gruppen** erscheint im Extensions-Reiter unterhalb der Extension-Liste. Beim ersten Start wird sie automatisch dorthin verschoben; falls nicht, Befehl **Extension-Gruppen in den Extensions-Reiter verschieben** ausführen.
- Extension → Ordner-Symbol bzw. Rechtsklick **In Gruppe verschieben…** → bestehende Gruppe wählen oder **Neue Gruppe…** anlegen.
- Extensions per **Drag & Drop** zwischen Gruppen ziehen (auch mehrere, mit Strg/Shift auswählen). Ablegen auf „Ohne Gruppe“ entfernt die Zuordnung.
- **Aus Gruppe entfernen** schiebt die Extension zurück nach „Ohne Gruppe“.
- **Gruppe umbenennen…** am Gruppenknoten; ein bereits existierender Name führt die Gruppen zusammen.
- Klick auf eine Extension öffnet ihre Detailseite.

Eine Gruppe existiert nur, solange mindestens eine Extension in ihr liegt – wird die letzte entfernt, verschwindet die Gruppe.

Die Zuordnungen liegen im globalen Speicher von VS Code und werden per Settings Sync mitsynchronisiert.

## Entwicklung

```bash
npm install
npm run compile      # oder: npm run watch
npm run package      # erzeugt extension-groups-0.2.0.vsix
code --install-extension extension-groups-0.2.0.vsix
```

Zum Debuggen den Ordner in VS Code öffnen und **F5** drücken.
