# Kopia i import Biblioteki

Polecenia uruchamiaj z katalogu aplikacji. Zachowaj kopię, raport i wynik eksportu z identyfikatorem pliku oraz SHA-256 w prywatnym archiwum poza Git. W repozytorium katalog `outputs/library/` jest ignorowany.

## Pobranie kopii

Użyj Pythona 3.9+ i ważnego tokenu OAuth dla konta z dostępem do arkusza oraz zakresem `https://www.googleapis.com/auth/spreadsheets.readonly`. Przekaż token przez zmienną środowiska `GOOGLE_SHEETS_ACCESS_TOKEN` z menedżera sekretów. Nie wpisuj go w polecenie ani do repozytorium.

```sh
python3 scripts/library-snapshot.py outputs/library/kopia-01.json
unset GOOGLE_SHEETS_ACCESS_TOKEN
```

Domyślnie skrypt czyta arkusz zespołu. Dla zamrożonej kopii dodaj `--file-id ID_KOPII`. Przed końcową migracją wstrzymaj edycję. Skrypt dwukrotnie pobiera oba zakresy i zapisuje plik tylko przy zgodności wyników. Nie zastępuje istniejącego pliku. Dwa zgodne odczyty nie wykluczają późniejszych zmian.

Zakresy obejmują `'Tapety '!A2:AD` i `'Wzorniki do dodania'!A1:O` bez limitu numeru wiersza. Pierwszy wiersz każdego zakresu zawiera nagłówki. Skrypt zachowuje luki i wpisy bez nazwy wewnątrz danych, w tym wiersz 310 z kopii pilotażowej. Na końcu pomija puste wiersze i samo formatowanie. Tylko w Tapetach pomija też końcowe wiersze szablonu, w których jedyną wartością jest TAK lub NIE w K. Notatka, link albo formuła zachowuje wiersz. Na końcu każdego wiersza pozostają komórki zawierające metadane, w tym kolor tła w AD. Po dodaniu kolumn poza zakresem najpierw zaktualizuj mapowanie. Importer pomija wartości podsumowania AC–AD przy budowaniu kart.

JSON zawiera tablice `tapety` i `tasks` z tekstem wyświetlanym w arkuszu, w tym datami. W `metadata` klucz np. `tapety:3` wskazuje rzeczywisty wiersz, a `0` oznacza kolumnę A. Zachowywane są dostępne formuły, notatki komórek, linki, fragmenty tekstu z linkami oraz ręcznie ustawione kolory tła RGB. Kopia nie odtwarza całego dokumentu Google, komentarzy dyskusyjnych, pozycji fragmentów tekstu ani reguł formatowania warunkowego. Kolory pozostają bez interpretacji. Przy zmianie kolejności wierszy w pliku testowym przenieś także ich metadane.

## Próba i zapis

```sh
node --import tsx scripts/library-import.ts outputs/library/kopia-01.json
export DATABASE_URL="file:$PWD/outputs/library/pilot.db"
node --import tsx scripts/library-import.ts outputs/library/kopia-01.json --db --csv outputs/library/proba-01.csv
```

Pierwsze polecenie pokazuje wynik dla pustej bazy. Drugie ustawia przykład ścieżki do istniejącej, zmigrowanej bazy testowej. Ostatnie porównuje kopię z tą bazą bez zapisu. CSV otwórz jako UTF-8 z separatorem średnikowym. Ustal przyczyny konfliktów i sprawdź liczby przed zatwierdzeniem.

Administrator może użyć podglądu i zatwierdzenia w Bibliotece. Lokalny operator z bezpośrednim dostępem do bazy może wykonać poniższe polecenia na sprawdzonej kopii testowej. Zastąp `ID_OPERATORA` własnym identyfikatorem audytowym. CLI korzysta bezpośrednio z bazy, więc dostęp do niego powinien mieć tylko uprawniony operator.

```sh
node --import tsx scripts/library-import.ts outputs/library/kopia-01.json --apply ID_OPERATORA
node --import tsx scripts/library-import.ts outputs/library/kopia-01.json --db
```

Po zapisie powtórna próba powinna zwrócić zera w `createdCollections`, `createdCopies` i `createdSources`. Liczniki `pul` i `jag` pokazują deklaracje przed odłożeniem duplikatów. Wszystkie tworzone egzemplarze czekają na spis. Powtórzone nazwy po ujednoliceniu odstępów i wielkości liter trafiają do wspólnej karty do przeglądu bez sztuk. Zadania są rekordami źródłowymi. Zmienione dane i brakujące wpisy wymagają porównania z historią. Import nie usuwa poprzednich wpisów ani nie nadpisuje ręcznych korekt. Przywrócenie stanu sprzed importu wymaga przygotowanej wcześniej kopii bazy.
