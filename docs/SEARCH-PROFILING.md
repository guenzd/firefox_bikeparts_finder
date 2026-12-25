# Suchlauf-Profiling

## Aktuellen Suchlauf aufzeichnen

1. Die aktualisierte Erweiterung laden und die Teilefinder-Seite neu öffnen.
2. Einen Artikel über ↻ aktualisieren oder eine Einzelteilsuche ausführen. Für einen Vergleich Produktname, EAN-Schalter, Variante, Preisbereich und „Bilder laden“ unverändert lassen.
3. Nach Abschluss in der Entwicklerkonsole **der Teilefinder-Seite** ausführen:

```js
JSON.stringify(getSearchProfiles(), null, 2)
```

4. Die vollständige Ausgabe bei Bedarf in `tmp.log` im Repository-Hauptverzeichnis ablegen. Die Datei ist ignoriert und wird nicht gepusht. Das Add-on schreibt sie nicht automatisch.

Die letzten 20 abgeschlossenen oder abgebrochenen Jobs liegen nur im Arbeitsspeicher. Ein Neuladen leert sie; `[]` während des ersten laufenden Jobs ist ebenfalls möglich. Profile enthalten Namen, EAN und Varianten und sollten vor einer Weitergabe geprüft werden. Einzelmessungen und komplette Listenläufe nicht ohne gleiche Bedingungen vergleichen.

Hohe `detail`-Zeiten können DOM-, Datenblatt- und Variantenwartezeiten enthalten. `navigation` misst nur den API-Aufruf, nicht den vollständigen Netzwerkabruf. Shops laufen parallel; ihre Zeiten dürfen nicht zur Gesamtlaufzeit addiert werden. Ein weiter rotierendes Browser-Ladesymbol misst nicht den Abschluss der Produktauslesung. `pageMismatch` und `readIssues` sind Diagnosehinweise, kein alleiniger Beweis einer bestimmten Ursache.

Bekannte Wunschlisten-URLs und gespeicherte Optionen sollten direkt unter `detail` geprüft werden, ohne vorheriges Listing. Shops ohne geeigneten gespeicherten Link benötigen weiterhin die Suche. Ältere oder nicht bestätigte Angebote sind kein Beleg für erfolgreiche frische Auslesungen.

`npm run profile:search` führt dagegen einen **simulierten** Controller-Benchmark aus, keinen echten Shop- oder Netzwerkvergleich. Die folgenden Abschnitte bewahren die historischen Messungen und Änderungen. Frühe Testzahlen und technische Zwischenstände gelten jeweils für die dort genannte Version.

## Historischer Ausgangsversuch 0.8.3: Messung und Grenzen

Die native Browsersteuerung lieferte am 25.10.2026 erneut `Sky Computer Use native pipe startup failed`, ohne erreichbare Browser. Deshalb enthält dieser erste Versuch **keine Messung realer Shop- oder Netzwerkzeiten**. Spätere Abschnitte werten vom Nutzer bereitgestellte echte Laufzeitprofile aus. Gemessen wurde der echte Suchcontroller mit deterministischer virtueller Uhr und simulierten Shopantworten. Matching, Cache-Auswahl, Wartezeiten, Wiederverwendung und Ergebnisabschluss laufen durch den produktiven Code.

`npm run profile:search` erzeugt einen JSON-Bericht. Die Szenarien liefern vier gültige Angebote; ein fehlendes Ergebnis lässt den Lauf fehlschlagen. Erfasst werden Controller-Laufzeit, Navigationen, Listing-/Detail-Auslesungen, erstellte Tabs und gleichzeitige Auslesungen pro Tab.

## Vorher / nachher

Ausgangsstand: Commit `0fdab45` (0.8.2). Zeiten sind simulierte Controller-Laufzeiten, keine prognostizierten Shop-Ladezeiten.

| Szenario | Vorher | Nachher | Tabs | Navigationen vorher / nachher |
| --- | ---: | ---: | ---: | ---: |
| Listing sofort verfügbar | 4.000 ms | 2.500 ms | 4 | 4 / 4 |
| Listing nach 2.500 ms verfügbar | 6.000 ms | 4.500 ms | 4 | 4 / 4 |
| Gespeicherte Produktseite sofort verfügbar | 750 ms | 750 ms | 4 | 4 / 4 |
| Drei Prüfungen gespeicherter Seiten | 2.250 ms | 2.250 ms | 4 insgesamt | 12 / 12 |
| Gespeicherte Seite: Laden 1.500 ms, Auslesen 600 ms | 2.700 ms | 2.700 ms | 4 | 4 / 4 |

In allen Szenarien bleibt höchstens eine Auslesung pro Tab gleichzeitig aktiv. Die Listing-Auslesezahl bleibt in den ersten beiden Fällen bei 8 bzw. 12 insgesamt. Es gibt keine zusätzlichen Shopseitenaufrufe.

Die Ausgangsmessung lässt sich reproduzieren:

```sh
git show 0fdab45:teilefinder/src/core/search-controller.js > /tmp/teilefinder-controller-before.js
node scripts/profile-search.mjs --controller /tmp/teilefinder-controller-before.js
npm run profile:search
```

## Befunde und Änderungen

1. Der Controller wartete vor jedem Listing-Auslesen zwei Sekunden. Selbst fertige Treffer benötigten dadurch mindestens vier Sekunden für zwei identische Auslesungen. Die erste Ladepause bleibt bei zwei Sekunden; nur die Stabilitätsprüfung bereits vorhandener Treffer oder Vorschläge erfolgt nach 500 ms. Das spart im sofort verfügbaren Listing-Szenario 37,5 %. Leere Seiten und Sicherheitsprüfungen behalten den langsameren Takt.
2. Ein Nachrichten-Timeout beendet die asynchrone Auslesung im Shop nicht. Dropdowns können deutlich länger dauern: bis zu 24 Kombinationen, jeweils Auswahlpause und Stabilitätsprüfung, bei mehreren Dropdowns zusätzliche Zwischenstufen. Ein Retry konnte daher erneut gleichzeitig Optionen auswählen. Eine Queue pro Shopdokument serialisiert verschiedene Auslesungen und teilt identische laufende Requests mit Wiederholungsversuchen. Abgeschlossene Ergebnisse werden nicht zwischengespeichert; erneute Prüfungen lesen frische Daten. Fehler geben die Queue wieder frei.
3. BIKE24-Verweise auf weitere Ausführungen verwendeten bisher eine unbegrenzte einzelne Nachrichtenwartezeit. Diese Auslesungen verwenden jetzt ebenfalls den begrenzten Nachrichtenpfad und prüfen nach der Wartepause erneut, ob der Suchjob noch aktiv ist.
4. Bekannte Produktseiten umgehen die Suche bereits. Ihre Lade- und Variantenwartezeiten wurden nicht pauschal verkürzt: ohne Live-Messung wäre die Gefahr zu groß, veraltete Preise oder Lagerstände zu übernehmen.

## Messungen im laufenden Add-on

Der Suchcontroller hält für die letzten 20 abgeschlossenen/abgebrochenen Suchjobs lokale Timing-Zusammenfassungen im Arbeitsspeicher. Keine Speicherung auf Disk und keine Übertragung. Nach einem Suchlauf in der Entwicklerkonsole der Teilefinder-Seite:

```js
getSearchProfiles()
```

Die Einträge enthalten Gesamtzeit und je Shop Aufrufzahl sowie aufsummierte Dauer für:

- `navigation`: Dauer der Tab-API-Aufrufe; **nicht** die vollständige Netzwerk-Ladezeit.
- `wait`: explizite Controller-Wartepausen.
- `listing`: Antwortzeiten für das Listing-Auslesen.
- `detail`: Antwortzeiten für Produktdetails, einschließlich Dropdown- und Datenblattwartezeiten.
- `cache.read`: Laden bekannter Produktlinks, einschließlich Warten auf ausstehende Cache-Schreibvorgänge.

Die Phasen messen verstrichene Zeit, keine reine CPU-Zeit. Shops laufen parallel, deshalb die Summen verschiedener Shops nicht als Gesamtzeit addieren. Die Übersicht enthält ab 0.8.9 auch den eingegebenen Produktnamen (`productName`), die hinterlegte EAN (`ean`), die Variante (`variant`) und die EAN-Einstellung (`useEAN`). Produktlinks werden nicht aufgenommen. Ein Neuladen leert sie.

## Weitere mögliche Engpässe

Wunschlistenartikel werden weiterhin nacheinander geprüft; die vier Shops eines Artikels laufen parallel. Ein langsamer Shop kann deshalb den nächsten Artikel verzögern. Eine Umstellung auf unabhängige Warteschlangen pro Shop würde mehr Ablaufänderungen erfordern, insbesondere bei nachträglich entdeckten EANs, Abbruch und Zwischenergebnissen. Sie ist hier nicht enthalten.

Für weitere gezielte Optimierung sind reale Timing-Zusammenfassungen entscheidend: hohe `detail`-Zeiten sprechen für Varianten/Datenblatt-Auslesung; hohe `wait`-Zeiten bei wenig Detailarbeit für Readiness-Erkennung. Die Rendering-Kosten der echten Browser-DOMs wurden mangels Browserzugriff nicht gemessen.

## Verifikation

Regressionen prüfen identische Treffer, schnellere stabile Listings, verzögertes Laden, direkte Produktseiten, Wiederverwendung von exakt vier Tabs über mehrere Suchen, unveränderte Sicherheitsprüfungs-Intervalle, begrenzte Profilhistorie sowie Queue-Deduplizierung, Serialisierung und Fehlerbehandlung.

Stand 0.8.3: 166 Tests bestanden; Firefox-Lint ohne Fehler/Warnungen; Chrome-Manifest-/Asset-Prüfung bestanden. Beide Pakete werden im Test auf reproduzierbare Inhalte geprüft. Eine echte Browser-/Shop-Abnahme steht weiter aus.

## Auswertung echter Nutzer-Messwerte / 0.8.4

Zwölf übermittelte Suchprofile: insgesamt 267,744 Sekunden (4:28 Minuten), Median 20,202 Sekunden, langsamster Lauf 60,129 Sekunden. Die folgenden Werte sind jeweils über alle zwölf Läufe **innerhalb eines Shops** aufsummiert; die Shops laufen parallel, daher die Shopzeiten nicht zur Gesamtlaufzeit addieren.

| Shop | Explizite Wartepausen | Detail-Antwortzeit | Detail-Aufrufe |
| --- | ---: | ---: | ---: |
| BIKE24 | 53,622 s | 42,756 s | 56 |
| Bike-Discount | 68,511 s | 82,964 s | 47 |
| bike-components | 110,147 s | 0,689 s | 57 |
| r2-bike | 175,269 s | 0,835 s | 105 |

Cache-Lesezeit insgesamt: 69 ms. Der 60-Sekunden-Lauf fällt mit 48,739 Sekunden Bike-Discount-Detail-Antwortzeit auf. Die Daten allein unterscheiden noch nicht, ob eine schnelle erfolglose Antwort durch Sicherheitsprüfung, noch nicht fertige Seite, umgeleitete URL oder fehlende Elemente verursacht wird. Hintergrund-Timer und asynchrone Leser können zusätzlich die expliziten Wartezeiten verlängern; das ist aus den Summen nicht eindeutig zuzuordnen.

Konkrete Korrekturen nach Codeprüfung:

- Eine in diesem Shoplauf bereits direkt geprüfte gespeicherte Produkt-URL wird nicht erneut als letzter EAN-Fallback geöffnet. Die normale Shopsuche und das Prüfen ihrer aktuellen Treffer bleiben erhalten. Neue Suchläufe prüfen die gespeicherten URLs wieder frisch.
- bike-components verlangt für feste Produkte ohne Variantenauswahl kein Dropdown mehr. Die aktuelle Preisangabe `auto-product-price` wird auch beim direkten Aktualisieren berücksichtigt. Fehlende frische Preise werden weiterhin nicht durch gespeicherte Preise ersetzt.
- Profiling zählt unter `outcomes` zusätzlich `ready`, `notReady`, `blocked`, `noResponse`, `errors` und bei Detailantworten `pageMismatch`. `pageMismatch` kann etwa eine kanonische Weiterleitung bedeuten, nicht automatisch einen Fehler. Alle Werte sind Anzahlen, keine Zeiten.
- Fertige Profile sind unveränderliche Momentaufnahmen. Nach einem Job-Timeout noch auslaufende Operationen verändern ihre Summen nicht nachträglich. Beim Abschluss noch nicht beendete Operationen können deshalb in den abgeschlossenen Phasenmessungen fehlen.

Die Regressionstests prüfen das Vermeiden doppelter Fallbacks, den aktuellen Preis/Lagerstatus fester bike-components-Produkte, das Ablehnen veralteter Preise, die Rückgabe-Klassifikation und unveränderliche Profil-Snapshots. Für diese Korrekturen wird keine neue Gesamtbeschleunigung aus den alten Messwerten behauptet; dafür ist ein erneuter realer Lauf erforderlich.

## Zweiter realer Lauf / 0.8.5

Die nächsten zwölf Profile dauern zusammen 299,378 Sekunden (4:59 Minuten), Median 21,350 Sekunden. Das sind 31,634 Sekunden mehr als im ersten Lauf; unterschiedliche Ladebedingungen sind in diesem Vergleich nicht kontrolliert. Eine reale Beschleunigung durch 0.8.4 ist damit nicht nachgewiesen.

Die neue Rückgabe-Klassifikation zeigt 218 Fehler, 77 bereite Antworten und 97 noch nicht bereite Antworten. Hinzu kommen 19 abweichende Seitenadressen, die als zusätzliches Merkmal gezählt werden. `blocked` wurde nicht gemeldet; daraus lässt sich bei fehlerhaften Auslesungen jedoch nicht sicher schließen, dass keine Sicherheitsseite beteiligt war.

| Shop | Fehler | Bereit | Nicht bereit |
| --- | ---: | ---: | ---: |
| BIKE24 | 33 | 15 | 15 |
| Bike-Discount | 37 | 11 | 9 |
| bike-components | 46 | 21 | 16 |
| r2-bike | 102 | 30 | 57 |

0.8.5 verkürzt keine weiteren Wartezeiten. Stattdessen wird der bisher grobe Fehlerzähler eingegrenzt:

- `errorKinds.noReceiver`: Auslese-Skript beim Senden noch nicht erreichbar.
- `errorKinds.disconnected`: unterbrochener Nachrichtenkanal.
- `errorKinds.timeout`: Nachricht nicht rechtzeitig beantwortet.
- `errorKinds.readerError`: vom Auslese-Skript zurückgemeldete Ausnahme.
- `errorKinds.other`: übrige Fehler.

Bei Skript-Ausnahmen enthält `readerErrors` zusätzlich den Standard-Fehlertyp, die relative Quelldatei samt Zeile/Spalte und, falls passend, eine eng begrenzte technische Fehlersignatur. Das funktioniert sowohl für synchrone als auch für asynchrone Fehler über den Browser-Adapter. Rohe Stacktraces und allgemeine Fehlermeldungen werden nicht in die Profile übernommen. Die Zahl unterschiedlicher Fehlersignaturen bleibt pro Shop und Suchjob auf acht begrenzt.

Für die nächste Eingrenzung genügt ein einzelner langsamer Artikel; die ganze Wunschliste muss dafür nicht erneut geprüft werden. Derselbe Konsolenaufruf liefert die erweiterten Informationen.


## Versuch: Bilder nicht laden / 0.8.6

In Firefox und Chrome wird vor dem ersten Shop-Aufruf eine Sitzungsregel für Bildanfragen installiert. Sie gilt nur für registrierte Shop-Tab-IDs und die vier Shop-Domains als Initiatoren. So werden auch Bilddateien von CDNs erfasst, ohne normale Shop-Tabs zu beeinflussen. Nur `image` wird blockiert; Skripte, CSS, Fonts, HTML und Produktdatenabfragen werden nicht blockiert. `challenges.cloudflare.com` ist als Request-Domain ausgenommen. Inline-Grafiken und bereits im HTML eingebettete Datenbilder benötigen keine separaten Netzwerkanfragen und werden durch diese Regel nicht entfernt.

Neue Shop-Tabs werden zunächst als leere Kinder des Teilefinder-Tabs angelegt, vor der Navigation registriert und mit der Bildregel versehen. Für leere Tabs kann das URL-Feld mangels allgemeiner `tabs`-Berechtigung fehlen; die Zuordnung wird dann über den expliziten `openerTabId` und ein validiertes Shop-Ziel geprüft. Es wird keine zusätzliche allgemeine `tabs`-Berechtigung verlangt.

„Bilder laden“ hebt die Sperre auf; die Auswahl bleibt lokal gespeichert. Bereits fehlgeschlagene Bildanfragen werden dadurch nicht automatisch neu gestartet: Shopseite neu laden oder nächste Suche abwarten. Beim Schließen verwalteter Tabs werden die Regeln bereinigt; Neustarts des Hintergrund-Workers stellen sie aus dem Sitzungsspeicher wieder her. Die zusätzliche `declarativeNetRequest`-Berechtigung kann beim Browser-Update einen Berechtigungsdialog auslösen.

Diese Änderung ist ein Ladeversuch, kein belegter Fix für die im letzten Profil beobachteten 218 Fehler. Eine echte Vorher-/Nachher-Messung mit aktuellen Profilen bleibt erforderlich. Live-Browsersteuerung ist weiterhin nicht verfügbar. Automatische Tests prüfen beide API-Modi, Registrierung vor der ersten Navigation, manuelle Tabs, Regelbereinigung, Worker-Neustart, Einstellungswechsel und Fehlerbehandlung.

Referenzen: [Mozilla DNR-Berechtigungen](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/API/declarativeNetRequest#permissions), [Tab-bezogene Sitzungsregeln](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/API/declarativeNetRequest/RuleCondition), [Tab-URL-Berechtigungen](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/API/tabs).


## Vollständiger Lauf aus `tmp.log` / 0.8.7

Lokale Profiling-Ausgaben werden künftig aus `tmp.log` im Repository-Verzeichnis gelesen. Diese Datei ist in `.gitignore` eingetragen und wird nicht veröffentlicht.

Der vorliegende Lauf enthält zwölf Profile mit insgesamt 294,061 Sekunden (4:54 Minuten), Median 20,806 Sekunden. Alle 187 klassifizierten Fehler sind `noReceiver`; kein `readerError` wurde gemeldet. Das grenzt den Fehler ein: Der Nachrichtenempfänger ist bei diesen Versuchen noch nicht installiert/erreichbar, statt dass die eigentliche Auslesefunktion eine Ausnahme zurückmeldet. Der sechste Lauf bleibt mit 60,057 Sekunden der langsamste; Bike-Discount benötigt dort über 44 Sekunden für abgeschlossene Detailantworten.

Die bisherigen Content-Skripte wurden erst bei `document_idle` angemeldet. In 0.8.7 werden sie bei `document_start` angemeldet. Eingehende Ausleseanfragen warten innerhalb der vorhandenen serialisierten Queue auf `DOMContentLoaded`, bevor DOM-Felder gelesen oder Optionen ausgewählt werden. Identische Wiederholungen teilen weiterhin dieselbe ausstehende Anfrage. Ein schon interaktives oder vollständig geladenes Dokument benötigt diese zusätzliche DOM-Wartephase nicht. Es kommen keine weiteren Tabs oder Shop-Seitenaufrufe hinzu.

Die Änderung adressiert die verspätete Anmeldung des Empfängers. Sie beseitigt weder die HTML-Ladezeit vor dem Start eines Dokuments noch lange Variantenprüfungen oder kanonische Weiterleitungen. Die tatsächliche Beschleunigung benötigt einen erneuten Live-Lauf. Tests prüfen die früh erreichbare Anmeldung, Aufschub bis `DOMContentLoaded`, Deduplizierung während des Wartens und frische Daten bei späteren Aufrufen.

Zur Bildsperre: Die vom Nutzer gelesene Sitzungsregel 840001 war für genau vier Tab-IDs installiert. Firefox-Version 157 enthält die in [Bug 1949623](https://bugzilla.mozilla.org/show_bug.cgi?id=1949623) ab Firefox 149 markierte Korrektur des In-Memory-Cache-Problems. Deshalb wird dieser alte Cache-Fehler nicht als belegte Ursache der weiterhin sichtbaren Produktfotos herangezogen. Eine konkrete Bildadresse bzw. der zugehörige Request ist zur weiteren Eingrenzung erforderlich; bloßes Ausblenden wäre kein Nachweis eingesparter Bilddownloads.


## Bildquellen-Richtlinie / 0.8.8

Die gemeldeten Resource-Timing-Einträge für ein sichtbares Produktfoto stammen von normalen `img`-Anfragen an den BIKE24-CDN. Ein vorgeschalteter `fetch` wurde für diese Einträge nicht festgestellt. `transferSize: 0` beweist bei dieser fremden Origin keinen Cache-Treffer: Ohne `Timing-Allow-Origin` werden diese Angaben ebenfalls auf null gesetzt ([MDN](https://developer.mozilla.org/en-US/docs/Web/API/PerformanceResourceTiming/transferSize)). Der Grund, warum die vorhandene Bildregel diese sichtbaren Fotos nicht verhindert hat, ist weiterhin nicht abschließend belegt.

Zur bisherigen Bildanfragen-Regel kommt deshalb eine unabhängige Bildquellen-Absicherung: Sitzungsregel 840002 hängt an HTML-Hauptdokument-Antworten der vier Shop-Domains in den registrierten Tabs einen zusätzlichen `Content-Security-Policy`-Header mit ausschließlich `img-src` an. Dieser Mechanismus hängt nicht vom Initiator einzelner Bildanfragen ab. Die Shop-Richtlinien werden nicht ersetzt oder gelockert. Die ergänzte Richtlinie setzt keine Vorgaben für Skripte, CSS, Verbindungen oder Unterframes. Bildquellen sind ausschließlich `https://challenges.cloudflare.com` und dessen HTTPS-Subdomains; normale Produkt-, CDN-, Daten- und Blob-Bilder werden nicht freigegeben. Inline-SVG-Markup ist keine separate Bildquelle und wird dadurch nicht entfernt.

Das sind Browser-Ladebeschränkungen, kein nachträgliches Verstecken per CSS. Eine zusätzlich angehängte Richtlinie kann bestehende Richtlinien nur weiter einschränken ([CSP](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy), [img-src](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/img-src)). Ein echter Browser-Test bleibt erforderlich; die Geschwindigkeit wird daraus nicht abgeleitet.

„Bilder laden“ entfernt beide Sitzungsregeln. Ein bereits geladenes Dokument behält seine empfangene Richtlinie bis zum nächsten Neuladen bzw. einer neuen Navigation. Daher nach dem Update und auch beim Wiederfreigeben von Bildern die Shopseiten neu laden bzw. die nächste Suche abwarten. Normale Shop-Tabs bleiben über die Tab-ID-Begrenzung ausgeschlossen; die Headerregel hat zusätzlich eine Begrenzung auf die vier Shop-Domains und `main_frame`. Es kommen keine neuen Berechtigungen hinzu.

Tests für Firefox und Chrome prüfen Installation beider Regeln vor dem ersten Shop-Aufruf, Erhalt vorhandener Shop-CSP durch `append`, die reine `img-src`-Vorgabe, Beschränkung auf registrierte Tab-IDs/Hauptdokumente/Shop-Domains sowie Entfernen beider Regeln beim Opt-out und Schließen.


## Artikelzuordnung / 0.8.9

Jeder Profil-Eintrag enthält den ursprünglichen Produktnamen, die eingegebene EAN, Variante und EAN-Einstellung. Der Produktname bleibt auch dann erhalten, wenn intern mit EAN oder einem vereinfachten Suchbegriff gesucht wird. Eine hinterlegte, aber deaktivierte EAN bleibt mit `useEAN: false` nachvollziehbar. Die Angaben bleiben zusammen mit den letzten 20 Profilen ausschließlich im Arbeitsspeicher der Teilefinder-Seite; ein Neuladen leert sie. Bereits vorhandene Profile werden nicht nachträglich ergänzt.

Für einen neuen Durchlauf die aktualisierte Erweiterung und anschließend die Teilefinder-Seite neu laden, die Wunschliste prüfen und danach `JSON.stringify(getSearchProfiles(), null, 2)` in `tmp.log` übernehmen. Produktnamen müssen nicht mehr manuell ergänzt werden.


## Gespeicherte Wunschlistenlinks / 0.8.10

Wunschlistenprüfungen setzen `refreshKnown`. Ist eine passende Produkt-URL bekannt, wird ausschließlich diese direkt aktualisiert; eine fehlgeschlagene Bestätigung löst keine Shopsuche aus. Frühere Ergebnisse bleiben über die vorhandene Zusammenführung als nicht bestätigt erhalten. Shops ohne bekannten Link werden weiterhin durchsucht. Die Einzelteilsuche behält ihren Such-Fallback. Gespeicherte Links ohne EAN werden auch bei später ergänzter EAN direkt geprüft; die EAN muss auf der frisch gelesenen Seite weiterhin bestätigt werden. Explizit abweichende gespeicherte EANs werden ausgeschlossen.


## Einzeltests / 0.8.14

Peaty’s (1000 ml) benötigt im Einzeltest 52,323 Sekunden; Bike-Discount liefert sechsmal kein auswertbares Detailangebot, davon 47,622 Sekunden innerhalb der Leseraufrufe. Powerbar (Cola) benötigt diesmal 16,844 Sekunden; bei BIKE24 werden acht abweichende Seitenpfade gemeldet. Die Ursache dieser Pfadabweichungen ist nicht bestätigt. r2-bike liefert beim ersten Artikel nach zwei `noReceiver`-Antworten einen bereiten Datensatz; seine abgeschlossenen Warte- und Leseraufrufe dauern zusammen rund 3,5 Sekunden. Ein weiter sichtbares Firefox-Ladesymbol beschreibt den Seitenladezustand, nicht den Abschluss unseres Auslesens; offene Netzwerkressourcen sind im Timingprofil nicht erfasst.

Die Bike-Discount-Variantenprüfung unterscheidet nun fehlende Bedienelemente (weiter versuchen) von einer durchgeführten Prüfung vorhandener Optionen (abschließen, auch ohne bestätigtes Angebot). Dadurch wird eine erfolglose vollständige Prüfung nicht sechsmal neu gestartet. Es werden dabei keine alten Preise als frisch bestätigt.

Die Auswahlbestätigung verwendet denselben allgemeinen Variantenvergleich wie die Vorauswahl, insbesondere für unterschiedliche Mengeneinheiten und Leerzeichen. Der Preisleser erlaubt Zusätze zu genau einem Eurobetrag, lehnt aber mehrere Geldbeträge weiterhin als mehrdeutig ab. Diese Fälle sind regressionsgetestet; welche Bedingung konkret im Live-Tab gescheitert ist, lässt sich aus dem ursprünglichen Profil nicht beweisen. Der direkte HTML-Abruf wird durch Cloudflare blockiert; eine interaktive Browserprüfung ist hier nicht verfügbar.

`readIssues` zählt nun `optionsMissing`, `noMatchingOption`, `selectionUnconfirmed`, `priceMissing`, `fromPrice`, `stockMissing` oder `selectionUnsettled` bei nicht bestätigten Varianten. Diese Zähler enthalten keine zusätzlichen Shopinhalte und bleiben im lokalen Profil. Für eine reale Folgemessung genügt zunächst Peaty’s; der Powerbar-Pfadfehler ist von dieser Änderung nicht behoben.


## Gespeicherte Auswahl / 0.8.16

Der persistente Produktlink-Cache und die Wunschlistendatei speichern nun Optionsart, IDs, Werte, Namen und Beschriftungen der tatsächlich ausgewählten Variante. Beim Direktaufruf werden diese Daten gesondert als `savedSelection` übergeben. Alte Preise, Lagerangaben und EANs werden weiterhin aus dem Fallback entfernt; auch die gespeicherte Auswahl wird nicht als frisch bestätigt ausgegeben. Native Dropdowns werden in ihrer Abhängigkeiten-Reihenfolge wiederhergestellt. Bike-Discount-Radios und bike-components-Optionen erhalten dieselbe gezielte Wiederverwendung innerhalb ihrer bestehenden Shop-Adapter.

Die Regression mit zwei abhängigen BIKE24-Dropdowns prüft bei der Wiederholung nur eine gespeicherte Kombination mit zwei Auswahlereignissen statt erneut vier Kombinationen. Entfernte Werte/Beschriftungen führen zurück zur normalen Prüfung, ohne beliebige fremde DOM-Elemente anzuklicken. Verschiedene Ausführungen unter derselben URL bleiben getrennt; für die nächste Auswahl auf derselben Seite ist keine erneute Navigation nötig. Tests prüfen zudem Cache-Wiederverwendung nach einem Neustart sowie den Datei-Roundtrip. Live-Geschwindigkeitsgewinne sind damit noch nicht gemessen.


## Getrennte Farbe und Größe / 0.8.17

Die Farbe wurde bisher nur über wenige Farbwörter im sichtbaren Seitentext erkannt. Das reicht bei eingeklappten Produkteigenschaften nicht. Der gemeinsame Leser wertet deshalb explizit beschriftete Farbzeilen in Tabellen und Definitionslisten sowie `itemprop="color"` aus. Widersprüchliche Eigenschaften werden nicht bestätigt. Zusammengeschriebene Wörter mit Großbuchstaben im expliziten Farbfeld werden getrennt; Produktnamen und Beschreibungstexte werden dafür nicht umgedeutet.

Die allgemeine Bekleidungsregression kombiniert eine M-Radiooption mit einer nur im DOM vorhandenen Farbzeile. Sie prüft Schwarz, eine zusammengesetzte Farbbezeichnung, eine falsche Größe und eine abweichende Farbe. Vorhandene Tests stellen weiterhin sicher, dass ein Produktname mit einem farbähnlichen Technologiebegriff nicht als Farbbestätigung gilt. Der vom Nutzer genannte aktuelle Tab nennt Schwarz; der abrufbare externe Seitenstand nennt eine andere Farbe und ist daher kein Live-Nachweis für diesen Tab.

## Wunschlisten-Warteschlangen und Bereitschaftssignal (0.8.32)

Jeder Shop besitzt eine serielle Warteschlange für Initialprüfung und spätere EAN-Eingrenzung. Ein langsamer Shop blockiert die folgenden Artikel der anderen Shops nicht mehr. Pro Teilefinder-Tab bleibt es bei höchstens vier verwalteten Shop-Tabs. Profile entstehen je Artikel; ihre `elapsedMs` enthalten nun auch die Wartezeit in den Shop-Warteschlangen. Diese Zeiten dürfen bei einem Listenlauf **nicht addiert** werden. Für einen vollständigen Lauf mit gemeinsam gestarteten Artikeln entspricht das Maximum näherungsweise der Gesamtdauer.

Ein leichtes Bereitschaftssignal kann die erste feste Produktseiten-Pause verkürzen, wenn die Navigation zu einem anderen Produktpfad sicher erkennbar ist. Bei gleichem Pfad, unbekanntem Ausgangsdokument, fehlendem Empfänger oder ausbleibender Bereitschaft bleibt der bisherige begrenzte Wartepfad erhalten. Listing-Stabilität und langsamere Sicherheitsprüfungsintervalle bleiben unverändert. Dropdowns enden früher nur bei frisch bestätigter EAN, passender Variante, exaktem Preis und bekanntem Lagerstatus; eine Datenblatt-EAN reicht nicht. Gleichzeitige Statusmeldungen werden für die Darstellung gebündelt, die zugrunde liegenden Ergebnisse sofort verarbeitet.

Ein Live-Vergleich am 30.10.2026 mit derselben vorhandenen 12-Artikel-Wunschliste ergab weiterhin 35 bestätigte Shop-Angebote mit identischer Abdeckung je Artikel und denselben 445,95 € als Teilsumme. Der vorangegangene sequenzielle Lauf lieferte rund 223,5 Sekunden summierte Artikelzeiten; der Warteschlangenlauf rund 136,4 Sekunden bis zum letzten Artikel. Das entspricht in diesem einzelnen Vergleich etwa 39 % weniger Zeit. Netzwerk, Seitencaches und Hintergrundtab-Timer sind damit nicht kontrolliert; dies ist keine allgemeine Geschwindigkeitsgarantie. Während des Warteschlangenlaufs waren genau vier Tabs verwaltet. Beim Entwicklungs-Neuladen zurückgebliebene ältere Test-Tabs wurden anschließend geschlossen.

Die zusätzlichen Szenarien `readyProductSignal` und `loadingProductSignal` in `npm run profile:search` sind weiterhin **Simulationen**. Bei sofort beziehungsweise nach 100 ms verfügbarem Produktdokument entfällt dort die bisherige 750-ms-Pause, ohne zusätzliche Produkt-Auslesungen oder Shop-Tabs. Regressionstests prüfen außerdem unabhängigen Fortschritt, einen aktiven Auftrag pro Shop, EAN-Eingrenzung in derselben Warteschlange und Abbruch vor dem Start wartender Aufträge.

## Chromium: verzögertes BIKE24-Rendering (0.8.36)

Ein Live-Lauf der vorhandenen 11-Artikel-Liste in Chromium benötigte vor der Korrektur rund 205,7 Sekunden. Die ersten BIKE24-Produkte liefen in das 60-Sekunden-Limit; im Hintergrund fehlten Preis- und Verfügbarkeitselemente trotz vollständig geladenem Dokument. Derselbe Artikel wurde mit sichtbarem Shop-Tab in 10,5 Sekunden bestätigt. Der veröffentlichte BIKE24-Produktcode stellt die Widget-Montage in eine `requestAnimationFrame`-Warteschlange; diese läuft im versteckten Chromium-Tab nicht zuverlässig an.

Der Fallback ist deshalb ausdrücklich auf Chromium und ungerenderte BIKE24-Widgets beschränkt. Er liest aktuelle Metadaten der geladenen Produktseite und die schreibgeschützte Verfügbarkeitsantwort desselben Shops. Ein Optionssatz muss vollständig und ohne doppelte oder unbekannte Werte auf eine konkrete Antwortzeile abgebildet sein. Aufpreise sind nur mit dem aktuellen Steuersatz berechenbar. Eine GTIN einer anderen Option oder eine unzugeordnete Datenblattliste darf die Auswahl nicht bestätigen. Weder gespeicherte Preise noch gespeicherte Varianten ersetzen frische Nachweise. Firefox und bereits gerenderte Widgets behalten ihren DOM-/Dropdown-Pfad; Tab-Anzahl und Shop-Warteschlangen bleiben gleich.

Der erneute Chromium-Lauf mit denselben 11 Artikeln dauerte rund 66,6 Sekunden bis zum letzten Artikel. BIKE24-Details der ersten Produkte lagen bei ungefähr 0,2 bis 0,8 Sekunden und liefen nicht mehr in das 60-Sekunden-Limit. Ein isolierter Hintergrundtest dauerte 4,6 Sekunden statt 60 Sekunden; der zusätzliche Test mit Produktname, EAN und einer konkreten Zahlenvariante wurde in 7,3 Sekunden bestätigt. Es blieben vier verwaltete Shop-Tabs. Ein separater `noReceiver`-Fehler bei Bike-Discount im ersten Listenartikel wurde beim anschließenden Einzel-Refresh nicht wiederholt; danach war dieser Artikel in allen vier Shops frisch bestätigt. Netzwerk und Cachezustände sind bei diesen Einzelmessungen nicht kontrolliert.

Die anschließende Firefox-Abnahme mit der bestehenden 12-Artikel-Liste lief in rund 134,3 Sekunden durch: 36 frisch bestätigte Artikel-Shop-Zuordnungen, unverändert 445,95 € Teilsumme und vier verwaltete Tabs. Der Adapter meldete `firefox`; der Chromium-Fallback war damit deaktiviert. Die automatisierten Regressionen prüfen zusätzlich diesen Ausschluss, den unveränderten Pfad bereits gerenderter Widgets, exakte Mehrfachoptionen und SKU/EAN-Zuordnungen, Aufpreise/Steuern sowie das Ablehnen unvollständiger und veralteter Daten. Stand: 241 erfolgreiche Tests, Firefox-Lint ohne Meldungen und Chrome-Paketprüfung erfolgreich.

Hintergrund zur browserseitigen Einschränkung: [Chrome: Background tabs](https://developer.chrome.com/blog/background_tabs). Die shopseitige Render-Warteschlange wurde zusätzlich im während der Untersuchung ausgelieferten BIKE24-Produkt-JavaScript geprüft.

Der abschließende Wiederholungslauf mit dem gepackten Chromium-Stand 0.8.36 bestätigte 33 Artikel-Shop-Zuordnungen bei 11 Artikeln in rund 66,5 Sekunden; vier Tabs wurden wiederverwendet. Alle BIKE24-Detailaufrufe antworteten ohne Lese- oder Transportfehler, ihre summierten Detailzeiten pro Artikel lagen bei rund 0,2 bis 0,8 Sekunden. Dieser Lauf enthielt keinen fehlgeschlagenen Bike-Discount-Erstaufruf mehr. Firefox und Chromium haben unterschiedliche vorhandene Listen; ihre Trefferzahlen sind daher kein direkter Browservergleich.

## Verknüpfte Ausführungen und Packungsgrößen (0.8.37)

Bei BIKE24 können Links nur die Packungsgröße beschreiben, während der Geschmack erst als Dropdown auf der Zielseite angeboten wird. Ein fehlender Geschmack im Linktext darf diese Seite nicht vorzeitig ausschließen. Die Detailabfrage erhält die gewünschte Variante und die unveränderte EAN. Bei einer Namenssuche werden außerdem die frisch gelesenen Namen verknüpfter Ausführungen erneut geprüft: Eine günstigere Einzelportion darf eine ausdrücklich gesuchte Mehrfachpackung nicht ersetzen.

Der gemeinsame Namensvergleich erkennt Stückzahlen in generischen Packungsnotationen wie „24er“, „24 Stück“ und „24x50g“. Andere Stückzahlen, Größen und Modellnummern bleiben verschieden. Die Regressionstests verwenden allgemeine Beispieldaten, keine produktbezogenen Suchwortausnahmen.

Live geprüft in Firefox und Chromium mit demselben vorhandenen Produktnamen, Geschmack und Maximalpreis 70 € bei ausgeschalteter EAN-Suche im Ad-hoc-Formular: Beide zeigten ausschließlich die gewünschte 24er-Box zum aktuellen BIKE24-Preis von 46,99 € statt des billigeren Einzelbeutels. Firefox benötigte rund 52,2 Sekunden für die vier Shops; Chromium rund 24,8 Sekunden. Je Erweiterungsseite blieben vier verwaltete Shop-Tabs. Die gespeicherte EAN-Einstellung des Wunschlistenartikels wurde nicht verändert.

Die eigenständige Datenfrage bleibt ausdrücklich getrennt: Eine EAN in einer Liste mehrerer Datenblatt-GTINs bestätigt keine konkrete Box-/Geschmacksoption. Eine explizit anders zugeordnete Einzelartikel-EAN wird nicht zur Box-EAN umgedeutet. Die aktivierte EAN-Suche kann ein Angebot daher weiterhin als unbestätigt ablehnen. Die Korrektur erfindet weder Kennungen noch eine Zuordnung anhand der Tabellenreihenfolge. Stand: 245 erfolgreiche automatisierte Tests.

## EAN zuerst, anschließend Name mit demselben Preisfilter (0.8.38)

Einzelteilsuche, Einzelaktualisierung und Wunschlistenprüfung verwenden nun dieselbe zweistufige Folge je Shop: erst EAN; wenn kein exakt bepreistes Angebot zur gewünschten Variante innerhalb beider Preisgrenzen vorliegt, anschließend Name mit denselben Filtern. Ein passender, aber nicht lieferbarer EAN-Treffer im Preisbereich löst diesen Rückfall nicht aus. Ausgewiesene Sicherheits-/Transportfehler führen ebenfalls nicht zu einer zusätzlichen Suche.

Namensangebote tragen `matchMode: name-fallback`. UI, Sammellauf, gespeicherte Ergebnisse und Dateiexport erhalten diese Kennzeichnung. Solche Angebote werden nicht nachträglich am ursprünglichen EAN-Filter entfernt und bekommen keine EAN aus anderen Shops zugewiesen. Die gespeicherte Such-EAN bleibt unverändert; eine tatsächlich andere gelesene Kennung bleibt am Angebot erhalten. Erfolgreiche EAN-Ergebnisse anderer Shops bleiben bestehen. Passend benannte bekannte Produkt-URLs werden auch im Rückfall zuerst frisch geprüft, statt stets eine neue Suche zu öffnen.

Zusätzlich vergleicht der Listing-Vorfilter unbeschriftete Millimeterangaben nicht pauschal als dieselbe Eigenschaft: Ein Klemmdurchmesser darf die Suche nach einer Länge nicht vor der Dropdown-Prüfung ausschließen. Eindeutige Reifenbreiten und ausdrücklich gleich benannte Achsen bleiben vorfilterbar. Die Reifen-Regression verwendet dafür eine eindeutige ETRTO-Ausführung; eine separate Regression prüft den Durchmesser-/Längenfall über den echten Suchcontroller.

Bei einem zusätzlichen Firefox-Test blieb das BIKE24-Widget trotz geladenem Dokument teilweise uninitialisiert (17 nicht bereite Detailantworten, 60-Sekunden-Limit). Der vorhandene Abruf frischer Seitenmetadaten und explizit zugeordneter Verfügbarkeitsdaten darf deshalb inzwischen in beiden Browsern einspringen, wenn Produktfelder fehlen oder die DOM-Auswertung kein Angebot liefert. Erfolgreiche DOM-/Dropdown-Auslesungen behalten ihren bisherigen Pfad ohne zusätzlichen Abruf. Pro Detailprüfung wird dieser Datenabruf höchstens einmal versucht. Aktuelle Optionszuordnungen, Preise, Aufpreise/Steuern und GTIN-Evidenz werden weiterhin geprüft; alte Wunschlistenpreise werden nicht verwendet.

Die abschließende vollständige Firefox-Abnahme verarbeitete 13 Artikel in rund 135,3 Sekunden: 43 frische Artikel-Shop-Zuordnungen, davon drei Namensrückfälle, bei genau vier verwalteten Tabs. Beide zuvor untersuchten Artikel behielten EAN und eingeschalteten EAN-Schalter. Bestätigt wurden unter anderem die 24er-Box zum aktuellen BIKE24-Preis 46,99 € sowie die 70-mm-Ausführung mit 90,99 € bei BIKE24 und 91,99 € bei Bike-Discount. Die Deda-Gegenprüfung in Chromium lieferte dieselben beiden Preise. Die Formular-EAN-Option stand anschließend in beiden Browsern wieder auf dem eingeschalteten Standard.

Ein Wiederholungs-Refresh der bereits gespeicherten Box in Chromium verwendete ausschließlich bekannte Produktseiten: keine Listing-Auslesung, drei BIKE24-Detailantworten mit zusammen rund 0,44 Sekunden und rund 1,72 Sekunden erfasster Wartezeit. Die Such-EAN blieb eingeschaltet und erhalten, das BIKE24-Namensangebot blieb ohne erfundene EAN gespeichert. Die Messwerte sind einzelne Live-Beobachtungen, keine allgemeine Geschwindigkeitsgarantie. Stand: 260 erfolgreiche Tests; die Sortierung der Wunschliste wurde in dieser Version nicht geändert.

## Begrenzte Modellnummer-Suche und Kaltstartvergleich (0.8.39)

Eine Namenssuche ohne passendes Angebot erhält höchstens einen Zusatzversuch mit genau einer eindeutig erkannten Modellkennung. Die kürzere Kennung dient ausschließlich zur Navigation; Listing und Detailauslesung behalten den vollständigen ursprünglichen Namen und die Variante. Zusätzlich prüft der Zusatzversuch Marke, exakte Modellkennung und gemeinsame beschreibende Wörter. Zubehör-/Kompatibilitätsverweise, andere Modelle und Marken werden nicht als passendes Produkt übernommen. Mehrdeutige Modellangaben und Größen-/Mengenangaben starten keinen Versuch. Der Zusatzversuch läuft in derselben seriellen Shop-Warteschlange und demselben Tab, dauert höchstens 30 Sekunden und erweitert sich nicht weiter. Erfolgreiche Angebote – auch nicht lieferbare – bleiben unverändert. Scheitert der Zusatzversuch im Preis-/Variantenfilter, bleibt das ursprüngliche Ergebnis erhalten. EAN bleibt der erste Schritt; der Zusatzversuch kann erst in der anschließenden Namenssuche erfolgen. Sicherheitsprüfungen, technische Fehler und nicht lesbare Listings starten ihn nicht.

Live-Abnahme in Firefox: 13 vorhandene Wunschlistenartikel mit unveränderten Namen, EAN-Einstellungen, Varianten und Preisgrenzen in einer getrennten temporären Add-on-Instanz gesucht. Keine gespeicherten Produkt-URLs, Auswahlhilfen oder Treffer importiert. Ausgangsbasis: 44 vorhandene Artikel-Shop-Treffer, davon einer zuvor nicht bestätigt. Vor der Änderung wurde ein bisheriger Treffer nicht neu gefunden. Mit Modellnummer-Fallback wurden alle 44 bisherigen Treffer mit exakt identischen Produkt- und Varianten-URLs wiedergefunden. Zusätzlich erschien bei einem Artikel ein passender BIKE24-Treffer, dessen Ausführungen zuvor fehlten. Kein Verlust einer bisherigen Angebots-URL im Preisbereich. Die ursprüngliche Wunschliste und Historie bleiben vom getrennten Testzustand unberührt. Nach zusätzlicher Absicherung für nicht lesbare Seiten wurde der betroffene Artikel mit dem endgültigen Code nochmals ohne Cache gesucht und in allen vier Shops gefunden.

Automatisierte Abnahme: 277 erfolgreiche Tests. Die neuen Tests verwenden erfundene Modell-/Produktnamen und prüfen direkte Suche und Wunschliste, EAN→Name→Modell, unveränderte erfolgreiche bzw. nicht lieferbare Angebote, falsche Modelle, Zubehör, Marke, Preisgrenzen, Varianten, Sicherheitsprüfungen und nicht lesbare Seiten. Build, Firefox-Lint und Chrome-Paketvalidierung erfolgreich. Lokale Vergleichsdateien mit Wunschlistendaten bleiben ausschließlich in `outputs/`; sie gehören nicht zum Repository.

Chromium-Gegenprobe mit endgültigem Code und leerem Produkt-URL-Cache: derselbe Artikel ohne Eingabe-EAN und mit unverändertem Preisbereich in allen vier Shops gefunden, URLs identisch zum Firefox-Einzeltest, vier verwaltete Tabs. Der erste Durchlauf konnte r2-bike wegen eines noch offenen Cookie-Dialogs nicht auslesen; nach Ablehnen des Dialogs und erneutem Leeren des Testcaches war auch dieser Shop erfolgreich. Die Chromium-Original-Wunschliste wurde nicht verwendet oder geändert.

## Explizite EAN-Konflikte im Namens-Fallback (0.8.41)

Der in 0.8.38 eingeführte Namens-Fallback ließ auch ausdrücklich andere gelesene EANs als Angebote zu. Das war zu großzügig: Ein ähnlich benannter, günstigerer Artikel anderer Ausführung konnte so trotz aktiver Such-EAN im Vergleich landen. Seit 0.8.41 bleiben solche Treffer ausschließlich Vorschläge. Fehlende EAN und widersprechende EAN werden getrennt behandelt; fehlende Kennungen werden nicht ergänzt oder erfunden. Gleichwertige UPC/EAN-Darstellungen bleiben zulässig. Ein bewusst ausgeschalteter EAN-Filter bleibt ausgeschaltet.

Die Prüfung erfolgt vor Teil-/Endergebnissen und Cache-Schreibvorgängen sowie beim Anzeigen, Laden und Importieren vorhandener Wunschlisten. Gesuchte EAN und gefundene abweichende Kennung bleiben erhalten; der Kandidat geht nicht verloren, sondern wird zu den ähnlichen Produkten verschoben. Bestpreis, lieferbare Shops, Summen und Popup verwenden denselben Filter. Ein alter URL-Vergleich allein konnte diesen Fehler nicht erkennen, weil der unpassende Artikel bereits in der Vergleichsbasis enthalten war.

Firefox live geprüft: vorhandener falscher Namens-Fallback-Treffer wurde nach Neuladen ohne Suche als Vorschlag ausgesondert; anschließende echte Einzelaktualisierung behielt das Ergebnis bei. Die gesuchte EAN und die korrekten Angebote anderer Shops blieben erhalten. Generische Regressionen prüfen zusätzlich Teilnachrichten, Cache, fehlende/abweichende Kennungen, gespeicherte Daten, Summen, Popup, deaktivierte EAN und UPC/EAN-Gleichwertigkeit.

Chromium live geprüft: direkte Suche mit aktivierter Ziel-EAN und Namens-Fallback lieferte beim betroffenen Shop ausschließlich einen Vorschlag mit abweichender EAN, kein Angebot; der passende BIKE24-Treffer blieb erhalten. Die anders konfigurierte gespeicherte Chromium-Wunschliste wurde dabei nicht auf die Test-EAN umgestellt. Je Browser blieb ein Tab pro Shop erhalten. Abnahme: 286 Tests erfolgreich, Build und Firefox-/Chrome-Paketprüfungen bestanden.

## Identität vor Preisoptimierung (0.8.42)

Im Namens-Fallback konnte die Preisoptimierung eine günstigere Listing-Zeile ohne gelesene EAN als ausreichend ansehen und weitere Produktseiten überspringen. Die ursprüngliche Such-EAN bleibt jetzt auch bei der Detailplanung aktiv: Kandidaten mit fehlender Kennung werden innerhalb des bestehenden Preisfilters und Zeitbudgets geprüft, bevor ein günstigerer Preis weitere Identitätsprüfungen verdrängen darf. Ohne aktive EAN bleibt die bisherige Preisoptimierung erhalten; weiterhin höchstens ein verwalteter Tab je Shop.

Frische Detailantworten unterscheiden bestätigte Kennungen, abgeschlossene Prüfungen ohne Kennung und ungeprüfte Listings. Eine tatsächlich abweichende EAN bleibt ein Vorschlag. Ist im selben Shop ein Angebot mit passender EAN innerhalb des ursprünglichen Preis-/Variantenfilters vorhanden, verdrängt ein Angebot ohne Kennung dieses nicht. Andernfalls bleibt der abgeschlossene Namens-Fallback ohne erfundene EAN möglich. r2-bike meldet eine fehlende Kennung erst nach vorhandenem Produkt- und Beschreibungsbereich sowie abgeschlossenem Dokument; eine bereits explizit gelesene Kennung darf früher antworten.

Der Prüfstatus bleibt im Dateiexport erhalten. Alte Namens-Fallback-Angebote ohne Prüfstatus werden bis zur erneuten Detailprüfung zu Vorschlägen; ihre Produkt-URLs bleiben als Aktualisierungshinweise nutzbar. Weder URL noch gespeicherter Preis ersetzen eine frische Identitätsprüfung.

Automatisierte Abnahme: 298 Tests erfolgreich. Generische Fälle prüfen günstigere Angebote ohne Kennung, abweichende Kennungen, verzögerte und fehlgeschlagene Leser, zulässigen Namens-Fallback, Preis-/Variantenfilter, URL-Wiederverwendung und Export. Root-Build sowie Firefox-Lint ohne Fehler, Warnungen oder Hinweise; Chrome-Paketvalidierung erfolgreich.

Bei r2-bike ändert sich der Suchbegriff im URL-Fragment. Beim Wiederverwenden eines Tabs konnte dessen Adresse bereits den neuen Begriff enthalten, während die Seite noch die vorherigen Ergebnisse zeigte. Eine reine Fragmentänderung desselben Dokuments wird jetzt durch Neuladen abgeschlossen, auch bei wiederhergestellten Tab-Zuordnungen. Normale Produktnavigation und unveränderte Adressen lösen kein zusätzliches Neuladen aus. Gemeinsame Controller- und Firefox-/Chrome-Adaptertests sichern diesen Pfad ab.

Bereits frisch bestätigte EAN-Angebote werden vor dem Prüfen weiterer verknüpfter Ausführungen als Teilergebnis gesichert. Ein späteres Shop-Zeitlimit darf diesen Treffer nicht mehr verwerfen; der Hinweis auf die unvollständige weitere Prüfung bleibt bestehen. Ein Regressionstest hält die verknüpfte Auslesung gezielt offen und prüft den davor gesicherten Treffer.

Live-Abnahme mit einer getrennten Firefox-Installation und 14 ausschließlich als Suchparameter importierten Artikeln: 47 Artikel-Shop-Zuordnungen, darunter 46 der 47 bereinigten bisherigen Zuordnungen sowie eine zusätzliche Zuordnung. Bei BIKE24 lief eine bisherige Zuordnung auch beim Einzelversuch in das Zeitlimit; das Leseprofil zeigte 24 Detailantworten vor dem Abbruch. Dieser Befund führte zur zusätzlichen Sicherung bestätigter Teilergebnisse. Die vollständige Kaltstartmessung wurde vor dieser letzten Absicherung durchgeführt und ist daher kein Nachweis für einen fehlerfreien erneuten Gesamtlauf. Produkt-URLs aus der Referenz wurden nicht als Suchhinweise importiert.

Chromium-Gegenprobe gegen echte r2-bike-Seiten: Ein ausschließlich in der Testinstanz simulierter leerer erster EAN-Suchversuch erzwang den Namens-Fallback. Die Detailantworten lasen die richtige Kennung, eine abweichende Kennung und ein Angebot ohne Kennung aus. Ausschließlich die richtige Kennung blieb Angebot; die beiden anderen Kandidaten wurden Vorschläge. Die erste Ausführung ohne Kennung antwortete zunächst nicht bereit und wurde erneut gelesen. Der Test erfolgte mit sichtbarem r2-bike-Tab; zuvor hatte ein Hintergrundversuch keine neuen Suchergebnisse ausgelesen. Separat blieb in Chromium der zulässige BIKE24-Namens-Fallback für eine Mehrfachpackung ohne bestätigte Packungs-EAN erhalten, mit unveränderter gespeicherter Such-EAN. Keine Produktdaten dieses Tests stehen im ausgelieferten Matching-Code. Ursprüngliche Wunschlisten wurden nicht als Testzustand verändert.

## Aktivitätsanzeige unabhängig von Speicherzugriffen (0.8.47)

Die Einzelmarkierung verwendete bisher dieselbe Fertig-Menge wie die serielle Schreibwarteschlange. Ein Artikel wurde erst nach `storage.local.set` und dem anschließenden IndexedDB-Schreiben des Preisverlaufs als fertig markiert. Die Shop-Warteschlangen konnten währenddessen bereits den nächsten Artikel prüfen. Damit konnte das Reload-Symbol reproduzierbar am vorherigen Artikel stehen bleiben. Das vorhandene lokale Suchprofil enthält keine UI-/Schreibzeiten und belegt deshalb nicht die konkrete Verzögerung eines zurückliegenden Benutzerlaufs.

Abgeschlossene Shopprüfungen werden nun beim Empfang ihrer Abschlussmeldung unmittelbar separat vermerkt. Hervorhebung und Fortschritt verwenden diesen Suchabschluss; die Speicherung bleibt seriell und wird vor dem endgültigen Abschluss bzw. beim Abbruch weiter abgewartet. Es bleibt bei genau einer Markierung am ersten noch nicht vollständig geprüften Artikel. Doppelte Abschlussmeldungen starten keine weiteren Schreibvorgänge. Ein Regressionstest hält zuerst die Wunschlistenspeicherung und anschließend die Historie offen: Der Indikator muss bereits weitergeschaltet haben, während die gespeicherte Fertig-Menge noch unverändert ist. Bestehende Tests decken verschachtelten Shop-Fortschritt und das Erhalten von Ergebnissen beim Abbruch ab.

## Großschreibung bei bekannten Produktseiten (0.8.48)

Eine Bike-Components-Erstsuche las den Namen aus strukturierten Produktdaten; die direkte Folgeprüfung verglich zusätzlich die per `innerText` gelesene Seitenüberschrift. Deren CSS-Großschreibung wandelte ein scharfes s in SS um. Die bisherige Normalisierung machte daraus verschiedene Suchwörter, obwohl die gespeicherte URL und das Produkt identisch waren. Die gemeinsame Namensnormalisierung faltet nun ß/ẞ auf ss. Der Vergleich unterscheidet weiterhin andere Begriffe, Modellnummern, EANs und Varianten; es gibt keine produktbezogene Ausnahme. Regressionen prüfen zwei aufeinanderfolgende direkte Aktualisierungen mit frischen Preisen ohne erneute Listing-Suche sowie das Ablehnen einer tatsächlich anderen aktuellen Produktüberschrift.

Live-Abnahme in Firefox mit aktualisierter bestehender Testinstanz: zwei vollständige Einzelaktualisierungen bestätigten dieselben vier Bike-Components-Varianten-URLs frisch (`stale: false`). Die Bike-Components-Profile enthalten in beiden Läufen ausschließlich direkte Detailprüfungen, keine Listing-Auslesung; erfasste Detailzeiten zusammen rund 0,61 bzw. 0,41 Sekunden. Alle 17 gespeicherten Suchkonfigurationen einschließlich EAN-Einstellungen, Varianten und Preisgrenzen wurden vor/nach dem Update verglichen und blieben identisch. Der vollständige Bildschirm wurde vorher lokal gesichert und nach dem Update wiederhergestellt. 302 automatisierte Tests, Root-Build, Firefox-Lint und Chrome-Paketvalidierung erfolgreich. Die Vergleichsexporte bleiben ausschließlich unter `outputs/`.


## Eindeutiger Fortschritt und laufende Artikel (0.8.49)

Die Anzeige „Prüfe x / y“ berechnete x als Anzahl abgeschlossener Artikel plus eins. Gleichzeitig markierte sie den ersten unfertigen Artikel der Hinzufügereihenfolge. Weil EAN-/Namens-Fallbacks erneut in die Shop-Warteschlangen kommen, können spätere Artikel vorher abschließen. Die beiden Anzeigen bezeichneten deshalb unterschiedliche Dinge; ein nur wartender erster Artikel konnte trotz „3 / 13“ markiert bleiben.

Der Button zeigt nun ausdrücklich „x / y geprüft“ mit der Anzahl abgeschlossener Artikel. Die Einzelmarkierung verwendet die vorhandenen `batch-shop-active`-Meldungen statt der ersten unfertigen Zeile. Sie bleibt beim markierten Artikel, solange mindestens ein Shop tatsächlich daran arbeitet, und wechselt danach zu einem anderen laufenden Artikel. Wartende oder abgeschlossene Artikel werden nicht hervorgehoben. Der Teilfortschritt aus Shopmeldungen bleibt monoton, ist jedoch bis zum letzten Artikelabschluss auf 99 % begrenzt. Speicherung, Suchreihenfolge, Matching und ein Tab je Shop bleiben unverändert.

Regressionstests decken überholende Artikel, wartende Fallbacks, eine stabile Einzelmarkierung, vorzeitig vollständige Shopmeldungen, Einzelaktualisierung sowie verzögerte Speicher-/Historienzugriffe und Abbruch ab.


## bike-components-Domainwechsel (0.8.50)

Am 14. Dezember leitete die Shopseite gespeicherte `.de`-Produktlinks auf `.com/de-de/p/...` weiter. Die laufende Firefox-Testinstallation 0.8.48 durfte diese Domain nicht lesen; ihre Profile zeigten bis zu 73 `noReceiver`-Fehler für einen Artikel. Die Tab-Zuordnung verlor dabei die bekannte Tab-ID, weil Firefox ohne passende Hostberechtigung keine URL zurückgab. Eine isolierte Reproduktion mit dem damaligen Code erzeugte für drei Aufrufe drei Tabs ohne Schließen der vorherigen Tabs.

Die gemeinsame Firefox-/Chrome-Quelle nutzt nun die tatsächlich im Shop geprüfte Route `/de-de/search?filters[term]=...`. Hostberechtigungen, Content-Scripts, Bildregeln, Tab-Registry, Dateiexporte und Historienimporte berücksichtigen `.com` sowie alte `.de`-Links. Die Produktnummer verbindet alte und neue Pfade; unterschiedliche Produktnummern und fremde Hosts bleiben ausgeschlossen. Ein vorübergehend ohne URL gemeldeter eigener Tab wird wiederverwendet.

Neue Produktkarten werden über die aktuellen `data-testid`-Felder gelesen; ausschließlich der aktuelle Kartenpreis zählt. Der Variantenleser verknüpft die gewählte Radio-ID über die ausdrücklich gespeicherte Nuxt-`referenceKey` mit dem SKU-Eintrag der Produktdaten. So stammen EAN, Preis und Verfügbarkeit aus derselben Ausführung, auch beim ersten Seitenaufruf ohne `variantKey`. Die gespeicherte URL enthält danach diese Variantenkennung. Es gibt keine produktbezogenen Produktions-Sonderfälle.

Abnahme in der bestehenden Firefox-Testinstallation: 16 gespeicherte Wunschlistenartikel blieben nach dem Update erhalten. Eine Namenssuche ohne bekannte Produkt-URL fand den Aero 111 mit 29-622, EAN 4019238283907, 71,99 € und „Auf Lager“. Anschließend bestätigte eine EAN-Aktualisierung über den bisherigen `.de`-Link dieselbe Ausführung. Beide Aufträge verwendeten denselben Shop-Tab (keine zusätzliche Tab-Erzeugung beim zweiten Auftrag). Bei dieser Weiterleitung trat ein einzelner Transport-Timeout vor der erfolgreichen Antwort auf; eine generell verzögerungsfreie Aktualisierung ist damit nicht belegt. Chrome wurde durch die gemeinsame Testsuite und Manifest-/Paketvalidierung geprüft, nicht durch einen zusätzlichen echten Browserlauf. Insgesamt 311 Tests bestanden; Firefox-Lint meldete keine Fehler, Warnungen oder Hinweise.


## Gemeinsamer Maßstab für Fortschritt (0.8.51)

Der Artikelzähler wartete auf `batch-item-done`, während die Füllung aus abgeschlossenen Shopresultaten berechnet wurde. Deshalb konnte auch nach der Domainumstellung ein sichtbarer Balken bei „0 / 16 geprüft“ stehen. Außerdem werden die Resultate eines bereits fertigen Shop-Durchlaufs zunächst als `partial-result` übertragen, bis der gesamte Artikel inklusive EAN-/Namens-Abgleich fertig ist. Diese fertige Arbeit wurde von der bisherigen `done`-Zählung nicht unmittelbar erfasst.

Bei der Gesamtprüfung zeigen Button und Statuszeile nun denselben Prozentwert. Das Ende eines aktiven Shop-Durchlaufs zählt das Artikel-/Shop-Paar einmal. Weitere Prüfungen desselben Paars lassen den Fortschritt nicht zurückfallen und zählen nicht doppelt. Endgültige Resultate und Artikelabschlüsse bleiben berücksichtigt; 100 % gibt es weiterhin erst nach allen Artikelabschlüssen. Bei einer Einzelaktualisierung bleibt die Anzeige „x / 4 Shops“. Suche, Tab-Warteschlangen und Speicherung bleiben unverändert. Ein Regressionstest bildet 16 Artikel mit abgeschlossenen Shop-Durchläufen bei null endgültigen Artikelabschlüssen ab und prüft Zählergleichheit, Wiederholungen und die abschließende 100-%-Freigabe.

Die obere Übersicht und das Artikel-Popup nutzen jetzt dieselbe laufende Ergebnisansicht wie die Shoplisten. Zuvor verwendete die Übersicht ausschließlich die gespeicherte Wunschliste, die erst nach Artikelabschluss und serieller Speicherung aktualisiert wurde. Neue Shopresultate und ihr Datum werden damit schon vor diesem Abschluss sichtbar. Das Datum eines angezeigten Bestangebots stammt aus dessen Shopresultat; ein altes Angebot erhält nicht den neueren Zeitstempel eines anderen Shops. Die Anzeige verändert gespeicherte Ergebnisse nicht. Regressionstests prüfen neue Preise/Datumswerte bei noch null Artikelabschlüssen, unveränderte gespeicherte Daten, alte Angebotsstände und gemeinsames gedrosseltes Neuzeichnen der Übersicht und der Shoplisten.


## Doppelte r2-bike-Angebote und HTML-Beschriftungen (0.8.52)

Ein gemeldetes Angebot erschien zweimal unter derselben r2-bike-URL: einmal aus der allgemeinen Produktprüfung und einmal aus einer gespeicherten nativen Dropdown-Auswahl, deren Optionstext einen HTML-Block des Lieferstatus enthielt. Die allgemeine Angebotsidentität verwendete bisher URL plus Variantenbeschriftung; dadurch blieben die beiden Darstellungen getrennt. Der direkte HTTP-Abruf der gemeldeten Seite zeigte eine Sicherheitsprüfung, sodass die konkrete JSON-LD-Stelle nicht unabhängig aus diesem Abruf bestätigt werden konnte. Die gemeldeten Daten wurden als Regression im gemeinsamen Parser und im gespeicherten Anzeigepfad reproduziert.

Der gemeinsame Klartexthelfer dekodiert numerische und gebräuchliche benannte HTML-Entities, entfernt Tags und eingebettete Lieferstatus-Blöcke aus Produkt-/Variantenlabels. Strukturierte Produktdaten werden vor Matching und Ausgabe bereinigt; `uniqueOffers` bereinigt auch alte gespeicherte Beschriftungen beim Anzeigen. Bei r2-bike zählt die Produkt-URL samt tatsächlicher nativer Auswahl als Identität. Unterschiedliche URLs oder Dropdown-Werte bleiben getrennt. Produktüberschriften werden bei der direkten Prüfung nicht erneut in das Variantenfeld kopiert; Name und Variantenmerkmale bleiben getrennte Felder. Weder Produktnamen noch Kennungen sind im Produktionscode fest hinterlegt.

Die Kontrolle der tatsächlichen gespeicherten Firefox-Daten zeigte außerdem: Einer der beiden Treffer hatte keine Auswahl, der andere eine `select`-Auswahl mit HTML im Text. Deshalb ersetzt eine konkrete Auswahl zusätzlich den allgemeinen Seitentreffer nur bei gleicher Produkt-URL und ausdrücklich übereinstimmender GTIN. Ergänzende feste Merkmale wie die Farbe bleiben erhalten. Unterschiedliche native Werte und widersprüchliche Kennungen werden nicht zusammengeführt. Auch Dropdown-Optionstexte und gespeicherte Auswahlbeschriftungen werden bereinigt; IDs und Werte bleiben unverändert.

Abnahme in Firefox mit den tatsächlich gespeicherten Daten: Nach Aktualisierung der ruhenden Testinstallation auf 0.8.52 enthält die r2-bike-Shopliste für die gemeldete Kassette genau eine Zeile mit bereinigtem Variantenlabel, 157,50 €, EAN 8057628584421 und dem bisherigen bestätigten Lagerstatus/Datum. Es wurde keine Suche gestartet. Alle 17 zu diesem Zeitpunkt gespeicherten Wunschlistenartikel blieben erhalten. Die vollständige Suite umfasst 317 bestandene Tests; Firefox-Lint und Chrome-Paketvalidierung sind fehlerfrei.


## Stabile Artikelmarkierung (0.8.54)

Die Markierung ab 0.8.49 folgte der Menge aktiver Shopphasen. Nach einem Phasenende wechselte sie zu einem anderen Shopauftrag; eine später eingereihte Namens-/EAN-Nachprüfung konnte sie wieder auf eine frühere Artikelzeile zurückführen. Mit unabhängigen Shop-Warteschlangen ist diese Markierung keine monotone Artikelanzeige.

Die Zeile stellt nun den gesamten Artikelauftrag einschließlich wartender Folgeprüfungen dar: Markiert wird pro geöffneter Liste der erste noch nicht endgültig abgeschlossene Artikel in der bereits eingefrorenen Anzeige-Sortierung. Erst `batch-item-done` lässt die Markierung weitergehen; fertig gemeldete spätere Artikel werden übersprungen. Shopaktivitätsmeldungen ändern weiterhin die Fortschrittszählung, wählen jedoch keine Zeile mehr aus. Die Auswahl ist eine reine Berechnung ohne veränderlichen `highlighted`-Zeiger. Prozentwert, Speicherung, Matching und Suchplanung bleiben unverändert.

Regressionen prüfen aktive Phasen auf späteren Artikeln, wartende Fallbacks, verspätete Shopmeldungen, früh fertig werdende Artikel, verzögertes Speichern und eine vom Hinzufügen abweichende Preis-Sortierung mit geänderten Preisen während des Laufs. Alle beobachteten Zeilenpositionen müssen in derselben Ansicht monoton steigen und dürfen nie mehr als eine Zeile markieren.


## Gemeinsamer Artikeltakt für Prüfung und Markierung (0.8.55)

0.8.54 machte die Markierung monoton, behielt aber die unabhängigen Shop-Warteschlangen bei. Dadurch konnten mehr als die Hälfte der Shopprüfungen erledigt sein, während der erste Artikel auf eine späte Nachprüfung wartete. Die stabile Markierung allein löste den Widerspruch zur Prozentanzeige nicht.

`searchWishlist` startet nun einen Artikel nach dem anderen. Innerhalb eines Artikels bleiben alle vier Shops parallel; Namens-Fallback und EAN-Abgleich gehören noch zu diesem Artikel. Erst danach wird der nächste gestartet. Die Oberfläche sendet dieselbe eingefrorene Reihenfolge, die sie für die Markierung verwendet: aktuelle Liste zuerst, jeweils in der sichtbaren Sortierung. Ein Wechsel der Listen markiert keinen noch wartenden Artikel der anderen Liste. Ergebnisse und Preisverlauf bleiben erhalten, die Abbruchprüfung erfolgt vor jedem weiteren Artikel.

Die Änderung kann die Gesamtlaufzeit gegenüber unabhängig vorlaufenden Shops erhöhen. Dafür kann die erste Artikelprüfung nicht mehr bei 51 Prozent stehen: Bei 17 Artikeln trägt sie höchstens vier von 68 Shopprüfungen bei. Nachprüfungen werden weiterhin nicht doppelt gezählt. Regressionstests halten einen Shop offen, prüfen vier parallel gestartete Shops, verhindern das Vorlaufen anderer Artikel und prüfen die Reihenfolge einschließlich EAN-Abgleich. Ein UI-Test prüft die tatsächliche versendete Reihenfolge bei unterschiedlicher Sortierung und zwei Listen.


## Direkte Bestätigung gespeicherter bike-components-Ausführungen (0.8.56)

Der Suchlink war korrekt, ein alter gespeicherter `.de`-Produktlink leitete auf die neue `.com`-Seite mit `variantKey` weiter. Dort waren SKU, EAN und aktueller Preis vorhanden. Die Firefox-Prüfung meldete dennoch zwei Detail-Timeouts, einen initialen fehlenden Empfänger und rund 56,7 Sekunden Detailzeit. Der moderne Leser öffnete auch für eine konkrete gespeicherte SKU erneut das Dropdown und prüfte weitere Ausführungen. Die alte Wunschliste hatte an diesen Angeboten keine native `selection` gespeichert.

Bei direkten Aktualisierungen mit explizitem `variantKey` wird jetzt zuerst die ausgewählte SKU aus den frischen strukturierten Seitendaten gelesen und um die sichtbare Dropdown-Beschriftung ergänzt. Variantenkennung, EAN, Ausführung, Preis und Lagerstatus müssen über zwei Lesungen stabil bleiben. EAN-/Variantenfilter gelten weiterhin. Bei abweichender Auswahl, unbekanntem Status, fehlenden oder wechselnden Daten bleibt der reguläre Dropdown-Pfad aktiv. Neue Suchtreffer ohne direkten Aktualisierungsauftrag durchlaufen ebenfalls weiter die bisherige Variantenprüfung. Kein gespeicherter Preis wird als frisch übernommen; Produktnamen, URLs oder Kennungen werden nicht als Sonderfälle hinterlegt.

Regressionen prüfen alte Auswahlbeschriftungen, frische Preise statt Cachewerten, EAN-/Variantenkonflikte, Auswahl einer anderen Ausführung und instabile Preisdaten.

Live-Gegenprobe in der bestehenden Firefox-Installation: Nach Update auf 0.8.56 wurde ausschließlich der betroffene Wunschlistenartikel erneut geprüft. bike-components bestätigte 41,99 €, „Auf Lager“, 116 Glieder und EAN 4524667879565 frisch (`stale: false`), mit aktuellem Prüfzeitpunkt und neuer `.com`-Varianten-URL. Die Detailzeit des Shops betrug rund 5,14 Sekunden über fünf Antworten statt zuvor rund 56,69 Sekunden; zwei initiale Empfängerfehler blieben, kein Detail-Timeout. Das sind einzelne Messungen, keine allgemeine Laufzeitgarantie. Alle 17 Artikel und ihre Listenzuordnungen blieben erhalten. Chrome wurde durch gemeinsame Tests und Paketvalidierung geprüft; eine zusätzliche Chrome-Liveprüfung erfolgte nicht. 327 Tests sowie Firefox-/Chrome-Prüfungen bestanden.


## Farb-/Größenidentität bei bike-components (0.8.57)

Die Kontrolle der längeren Firefox-Liste zeigte verbleibende Altangebote, fehlende Varianten und einen Preisfilter-Ausschluss. Eine erneute Reifenprüfung mit 0.8.56 lief weiterhin in drei Detail-Timeouts. Die alte `.de`-Weiterleitung und auch ein neuer Link mit Größenkennung allein landeten bei der Standardfarbe/-größe. Erst die gemeinsam verwendeten, ausdrücklich gespeicherten Farb-/Produkt-ID (`productId`) und SKU (`variantKey`) öffneten die gewünschte Ausführung. Ein funktionierender Einzeltest mit nur einer Farbe hatte diesen Fehler nicht erfasst.

Der Leser löst deshalb EAN oder gespeicherte SKU über die flachen Nuxt-Varianten der aktuellen Produktfamilie auf. `masterKey` muss zur sichtbaren Produktnummer passen; unterschiedliche oder mehrdeutige Zuordnungen bleiben ausgeschlossen. Die ID des übergeordneten Farbprodukts und die Varianten-Referenz werden gemeinsam navigiert und gespeichert. Der Controller folgt maximal zwei solchen Hinweisen und validiert HTTPS, Shop und Produktnummer. Namens-Fallbacks erhalten die gewünschte EAN als Navigationshinweis. Angebote ohne gelesene Kennung benötigen zusätzlich einen passenden Originalnamen und bestätigte explizite Maßangaben.

Wenn native Größenoptionen ausdrücklich über ihre Radio-IDs auf SKU-Daten verweisen, liest der Adapter deren eigene JSON-LD-Preise und Verfügbarkeit über zwei stabile Durchläufe. Er muss dann nicht jede Größe durchklicken. Auch nicht lieferbare Optionen bleiben so auslesbar; fehlende oder wechselnde Zuordnungen behalten den bestehenden Dropdown-Pfad. Keine Produktions-Sonderfälle für Produktnamen, Suchbegriffe, URLs oder Kennungen.

Bei der Listenprüfung fiel zusätzlich auf, dass die Shop-Suche mit angehängten Größen bzw. abweichender Schaltungsnotation stark unspezifische Ergebnisse liefern kann. Die gemeinsame Normalisierung behandelt Zahlen mit `s`/`speed` als dieselbe Zählweise wie `-fach`; andere Modelle und Zählwerte bleiben verschieden. Ausschließlich der bike-components-Namensrückfall mit bekannter EAN darf für die Navigation einzelne Maßeinheiten und Trennzeichen auslassen. Originalname, EAN, Varianten- und Preisfilter bleiben erhalten. Karten mit kürzerem Titel werden in diesem Fall zur Detailprüfung zugelassen, erhalten aber keine erfundene EAN. Tests prüfen auch Packmengen, Modellnummern, verschiedene Gangzahlen und die unveränderte Identität über die Navigation hinweg.

Der gezielte Lockring-Test deckte einen zu breiten Zwischenstand auf: Der Leser sammelte auch Karten aus „Zuletzt angesehen“, und abgeschlossene Detailprüfungen ohne Kennung konnten trotz unpassenden Namens als Namens-Fallback gelten. Der endgültige Stand beschränkt neue bike-components-Suchergebnisse auf `#search-listing`. Verkürzte Kandidatentitel müssen weiterhin zum ursprünglichen Namen passen. Bei fehlender Kennung gelten zusätzlich Namens- und explizite Maßangaben; fremde Artikel werden auch aus gespeicherten Treffern und URL-Hinweisen ausgesondert. Verwandte andere Maße bleiben Vorschläge. Der Preisverlauf hatte diese falschen, kennungslosen Angebote nicht übernommen, weil er nur echte gelesene EANs speichert.

Gleiche bike-components-URLs mit expliziter SKU werden unabhängig von abweichenden Beschriftungen zusammengeführt. Bei gleicher Qualität gewinnt die vollständige native Auswahl. Unterschiedliche SKU-URLs bleiben getrennt. Das bereinigt auch bereits gespeicherte Dubletten ohne neue Suche.

Live-Abnahme: Ein kompletter Firefox-Durchlauf mit allen 17 vorhandenen Artikeln bestätigte die Farb-/Größenauflösung. Die anschließende allgemeine Suchnormalisierung und Namensabsicherung wurden an Kassette, Ventilen und Lockring gezielt gegengeprüft. Der endgültige Stand wurde nach diesen Gegenproben nochmals in der bestehenden Installation geladen; 3 Einkaufslisten- und 14 Beobachtungsartikel blieben erhalten, die ursprüngliche Ad-hoc-Eingabe und ihre Ergebnisse wurden wiederhergestellt.

In der 14er-Beobachtungsliste zeigt der endgültige Stand 9 frisch erkannte bike-components-Artikel, keinen unbestätigten Altbestand und 6 lieferbare Artikel innerhalb der vorhandenen Filter (332,20 €). Bestätigt wurden unter anderem die schwarze 30-mm-Ausführung für 54,99 €, die 13-fach-Kassette mit EAN 8057628584421 für 153,99 € und die schwarzen 60-mm-Ventile mit EAN 5060541582446 für 21,99 €. Die Ventile erscheinen einmal. Der Lockring hat weiterhin keinen bestätigten Treffer; die im breiten Zwischenstand unzulässig übernommenen kennungslosen Fremdangebote sind entfernt. DB-410, Suffield-Socken, N3W-Freilaufkörper und AFS 03 bleiben ebenfalls ohne bestätigten passenden bike-components-Treffer. Bei AFS 03 wurde eine ausdrücklich andere EAN gelesen und korrekt ausgeschlossen; der Aero 111 bleibt über der eingestellten Preisobergrenze. Nicht alle 14 Positionen sind deshalb als lieferbar oder gefunden zu werten.

337 Tests bestanden; Firefox-Lint ohne Fehler, Warnungen oder Hinweise, Chrome-Paketvalidierung erfolgreich. Chrome wurde über die gemeinsamen Quellen und Tests geprüft, nicht durch einen zusätzlichen Erweiterungs-Live-Lauf. Die Firefox-Vollprüfung fand vor den letzten Such-/Namensabsicherungen statt; die davon betroffenen Fälle wurden danach gezielt und der endgültige gespeicherte Anzeigestand erneut geprüft.
