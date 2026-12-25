# Teilefinder – Quellordner

Die aktuelle Anwendung ist eine eigenständige Erweiterung für Firefox und Chrome. Einstieg, Installation und Build-Anleitung stehen im [zentralen README](../README.md); die Bedienung im [Handbuch](../MANUAL.md).

## Aktuelle Erweiterung

- `src/ui/`: gemeinsame Oberfläche und Dialoge.
- `src/core/`: Suche, Produkt-/Varianten-/EAN-Abgleich, Wunschliste und Preise.
- `src/shops/`: Auslesen der vier Shops und Wiederherstellen ihrer Optionen.
- `src/data/`: IndexedDB für den Preisverlauf.
- `src/platform/`: native Browser-APIs, Nachrichten und Tab-Verwaltung.
- `src/assets/`: lokale Icons und Schrift, siehe [Assets](src/assets/README.md).
- `manifests/`: Firefox-MV2- und Chrome-MV3-Manifest mit gleicher Version.
- `*.test.mjs`: automatisierte Regressionstests; `test-sources.mjs` löst gemeinsame Testquellen auf.

Build und Tests **eine Ebene darüber**, im Repository-Hauptverzeichnis, ausführen:

```sh
cd ..
npm test
npm run build
```

Die Ausgabe liegt in `../outputs/`. Es gibt keinen notwendigen lokalen Web- oder Datenbankserver.

## Frühere Prototypen

Die alten Website-, Framework- und lokalen Playwright-Dateien wurden entfernt. Ihre Historie und der letzte vollständige Quellstand stehen in der [Prototyp-Historie](../docs/PROTOTYPE-HISTORY.md). Die frühere zweite Paketinstallation ist nicht mehr erforderlich. Alle `*.test.mjs` einschließlich `extract.test.mjs` prüfen die aktuellen Erweiterungsquellen.

Der bike-components-Adapter unterstützt die `.com`-Suchroute, aktuelle Produktkarten und den SKU-Bezug der neuen Variantenauswahl. `core/identifiers.js` hält die begrenzte `.de`-/`.com`-Shopidentität und den Produktnummernvergleich für alte Weiterleitungen. Gespeicherte URLs, Exporte und Preisverläufe dürfen beide Domains enthalten; andere Domains bleiben ausgeschlossen. Die Tab-Registry behandelt beide Hosts als denselben Shop.

Artikel besitzen eine optionale feste Zuordnung `list: 'buy' | 'watch'`; fehlende/alte Werte werden als `buy` normalisiert. Beide Gruppen bleiben im selben lokalen `wishlist`-Array, mit unveränderten IDs und gemeinsamer Preishistorie. Die UI filtert nur ihre Ergebnisansicht nach `wishlistList`; der Batch bekommt weiterhin alle Artikel. Ein Transfer schreibt ausschließlich die Zuordnung und startet keine Suche. Das versionierte JSON-Format 2 ergänzt `list` je Artikel und `screen.wishlistList`; der Import berücksichtigt die Listenzuordnung bei seiner Zusammenführung.

Die Reiter orientieren sich am [W3C-APG-Tabs-Muster](https://www.w3.org/WAI/ARIA/apg/patterns/tabs/): zwei beschriftete Panels, `aria-selected`, ein Tabstopp im Reiterstreifen sowie Pfeil-/Pos1-/Ende-Bedienung. Neue Reiter sind mindestens 30 px hoch, der Verschieben-Button 32 × 32 px; das liegt über der [WCAG-2.2-Mindestzielgröße von 24 × 24 px](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html). Sichtbarer Tastaturfokus bleibt auch im dunklen Design erhalten. Dies ist keine vollständige Konformitätsprüfung der gesamten Erweiterung.

Abnahme der Listenfunktion: 322 Tests bestanden. In Firefox wurden 17 bestehende Artikel automatisch der Einkaufsliste zugeordnet, ein Artikel per UI nach Beobachten und zurück verschoben und Reiter per Pfeiltasten gewechselt. Daten inklusive Originalreihenfolge und gespeicherter Ergebnisse waren nach dem Rundtest sowohl im Speicher als auch in `storage.local` identisch mit dem migrierten Ausgangsbestand. Neuladen stellte Einkaufsliste 17 / Beobachten 0 wieder her. Gemessen: Reiterhöhe 30 px, Transferbutton 32 × 32 px, korrekte Panel-Zuordnung und kein horizontaler Seitenüberlauf im geprüften Fenster. Chrome wurde durch die gemeinsame Testsuite und Paketvalidierung geprüft; kein zusätzlicher visueller Chrome-Lauf.

Der aktuelle bike-components-Leser bindet Farb-/Produkt-ID und SKU zusammen. Die flachen Nuxt-Daten werden ausschließlich für explizite Identitäten (`masterKey` → `variants` → `referenceKey` / `stdEan`) innerhalb der aktuellen Produktfamilie verwendet. Preise und Lagerstatus kommen weiterhin aus dem zugeordneten Product-Schema. Die Steuerung folgt maximal zwei validierten Varianten-Weiterleitungen im selben Shop und für dieselbe Produktnummer. Größenoptionen mit eindeutiger Radio-ID/SKU-Verknüpfung werden zweimal stabil gelesen, statt jede Option anzuklicken.
