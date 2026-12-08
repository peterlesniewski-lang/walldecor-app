# Ekran klienta — plan wdrożenia WallDecor

8 grudnia 2026 · Pierwotny plan · Analiza obejmuje `origin/main` na `59da311`

**Aktualizacja decyzji** — start równocześnie na Puławskiej i Jagiellońskiej. Bieżące ustawienia i obsługę opisuje [instrukcja modułu](EKRAN-KLIENTA.md). Poniżej zachowano pierwotne założenia.

## Cel pierwszego wydania

Pracownik przy dowolnej ladzie w salonie na Puławskiej lub Jagiellońskiej pokazuje klientowi dokładnie wybrany dokument. Klient może go przeczytać, zgłosić poprawkę, podpisać palcem lub rysikiem i pobrać swoją kopię przez QR. Pracownik widzi wynik na komputerze i może wydrukować ten sam PDF. Tablet działa w przeglądarce, bez konta pracownika.

Powstaje osobny moduł **Ekran klienta** i dwa skróty w Wypożyczeniach. Jedno stanowisko obsługuje jeden dokument naraz. Salon może mieć wiele stanowisk. W pierwszej wersji zamówienia trafiają do modułu przez przeciągnięcie PDF. Integrację z programem sprzedażowym, e-mail, SMS, reklamy i zdalne podpisywanie poza salonem odkładamy.

## 1. Obsługa w salonie

| Moment | Komputer pracownika | Tablet klienta |
|---|---|---|
| Start dnia | Wybierz salon i zapamiętane stanowisko. Sprawdź zielony status połączenia. | Logo WallDecor i nazwa salonu. Bez danych poprzedniego klienta. |
| Przygotowanie | Wybierz potwierdzenie w /wyp albo przeciągnij PDF do modułu. Sprawdź podgląd, odbiorcę, cel i stanowisko. | Nadal ekran powitalny. |
| Prezentacja | Kliknij **Pokaż klientowi**. Możesz zakończyć bez podpisu. | Wszystkie strony, powiększanie, przewijanie, **Zgłoś poprawkę**. |
| Podpis | Kliknij **Poproś o podpis** od razu albo po prezentacji. | Imię i nazwisko podpisującego, treść potwierdzenia, pole podpisu, **Wyczyść podpis**, **Podpisz i potwierdź** lub **Odmów**. |
| Korekta | Wycofaj wersję, popraw dane w źródle i wyślij ponownie. | Poprzednia wersja i jej roboczy podpis znikają. |
| Gotowe | Po trwałym zapisie widzisz **Podpisano**, godzinę, **Pobierz PDF**, **Drukuj**, **Pokaż QR**. | Podziękowanie, QR, czas do ukrycia i **Zakończ**. |
| Koniec | **Wyczyść ekran** jest zawsze dostępne, także bez podpisu. | Powrót do logo. Brak historii i możliwości cofnięcia do dokumentu. |

### Wypożyczenia

- Przy zapisanym wydaniu i w historii obok „Drukuj” dodaj **Pokaż na tablecie** oraz **Do podpisu**. Po zapisie nowego wypożyczenia można od razu wybrać tablet. Druk papierowy pozostaje dostępny.
- Obsłuż wydanie, przedłużenie, zwrot częściowy i pełny oraz rozliczenie samej kaucji. Każde zdarzenie ma własną treść i własny podpis. Przy „Biuro archi” zachowaj nazwę biura i 0 zł. Osoba odbierająca może mieć inne nazwisko niż klient w rejestrze.
- Pokaż te same pozycje, terminy i kwoty co na odpowiadającym wydruku. Przy zwrocie rozdziel kwotę zwróconą teraz i saldo. Nie wyświetlaj wewnętrznych notatek ani innych klientów.
- Domyślnie klient podpisuje odbiór lub potwierdzenie konkretnego zdarzenia. Pracownika identyfikuje zalogowane konto. Jeśli potrzebne są dwa podpisy odręczne, dodajemy osobny krok dla pracownika.
- W pierwszym wydaniu podpis dotyczy już zapisanej operacji. Odmowa lub awaria pozostawia widoczne „Brak podpisu”. Pracownik może wydrukować dokument. Podpis, ponowienie i skan QR nigdy nie rejestrują ponownie wydania, zwrotu ani ruchu kaucji. Przed fizycznym przekazaniem wzornika pracownik sprawdza potwierdzenie.
- Poprzednie podpisane wersje można pobierać z historii. Nowe podpisy dotyczą bieżącego zdarzenia. Zmiana wersji w trakcie podpisywania przerywa starą sesję. Korekty zarejestrowanych operacji wykonujemy zgodnie z obecnym procesem rozliczeń.

### PDF z dowolnego programu

1. **Nowy dokument** → wybór pliku lub przeciągnięcie. Nazwa, numer zamówienia i opcjonalne powiązanie z wypożyczeniem. Pracownik sprawdza miniatury wszystkich stron przed pokazaniem.
2. Pracownik wybiera sam podgląd, potwierdzenie odbioru albo akceptację zamówienia. Klient widzi dokładne oświadczenie nad polem podpisu. Nie utożsamiamy obejrzenia z akceptacją.
3. Proponowane limity pilotażu to 20 MB i 50 stron. Obsłuż zwykłe PDF, skany, wielostronicowe dokumenty, układ poziomy i polskie znaki. Przy haśle, uszkodzeniu, aktywnych elementach lub nieobsługiwanym formularzu pokaż przyczynę i poproś o statyczny eksport. Dokumenty z istniejącym podpisem cyfrowym pozostaw w oryginale i wyłącz ich ponowne podpisanie w pilotażu.
4. Zachowaj oryginał. Utwórz statyczną wersję do prezentacji. Na tablecie pokaż dokładnie jej strony. Dopisz stronę potwierdzenia z nazwą i identyfikatorem wersji, liczbą stron, skrótem SHA-256 pokazywanego pliku, treścią oświadczenia, podpisem, datą, godziną, salonem i pracownikiem. Nie nakładaj podpisu na przypadkowe miejsce w zamówieniu.
5. Przy samym podglądzie pracownik może jawnie udostępnić przez QR niepodpisaną kopię oznaczoną jako podgląd. Przy żądaniu podpisu QR pojawia się dopiero po utworzeniu końcowego PDF.

## 2. Trzy odrębne rodzaje dostępu

| Adres roboczy | Uprawnienia i zachowanie |
|---|---|
| `/ekran-klienta` | Panel po zalogowaniu. Zakładki Stanowiska, Nowy PDF, Historia. Pracownik obsługuje wybrany salon i swoje dokumenty. Kierownik ma historię macierzystego salonu. Administrator zarządza oboma salonami. Dostęp do potwierdzeń w /wyp podlega też dotychczasowym uprawnieniom do wypożyczenia. |
| `/ekran` | Pełnoekranowa strona tabletu poza układem panelu. Wyłącznie aktualna prezentacja przypisana do urządzenia. Brak menu firmy, wyszukiwarki i archiwum. |
| `/odbior` | Telefon klienta bez logowania. Dostęp do jednej wersji PDF na podstawie krótkotrwałego uprawnienia. Brak danych innych dokumentów i możliwości podpisywania. |

**Parowanie.** Kierownik lub administrator tworzy np. „Puławska · lada 1”. Na tablecie otwiera /ekran. Tablet pokazuje jednorazowy kod ważny 5 minut. W panelu kierownik wybiera stanowisko, wpisuje kod i potwierdza zgodność obu ekranów. Ogranicz liczbę prób. Serwer wydaje urządzeniu odwoływalną sesję w bezpiecznym ciasteczku HttpOnly. Ponowne parowanie unieważnia stary dostęp. Dodać **Odłącz urządzenie** na wypadek utraty tabletu.

**Wybór stanowiska.** Przy jednym dostępnym ekranie wybierz go automatycznie i zawsze pokazuj nazwę. Przy wielu zapamiętaj ostatni wybór dla pracownika, przeglądarki i salonu. Po zmianie salonu ustal dostęp od nowa. Serwer sprawdza przy każdej operacji konto, uprawnienia operacyjne, salon dokumentu, urządzenie i właściciela sesji. Nie zmieniaj przypisania kosztowego HR.

**Zajęta lada.** Drugi pracownik widzi „Zajęty” bez treści dokumentu. Nie może nadpisać prezentacji. Właściciel może ją zakończyć. Kierownik może awaryjnie wygasić sesję z zapisem w historii. Stanowisko można odłączyć niezależnie od dokumentów podpisanych wcześniej.

## 3. Odbiór przez QR

- Kod na tablecie służy wyłącznie do pobrania PDF. Jest niezależny od stałego QR na grzbiecie wzornika i kodu parowania. Nie wymaga aplikacji ani konta WallDecor.
- Po podpisie tablet pokazuje QR przez 90 sekund. Klient może wcześniej kliknąć **Zakończ**. Pracownik może wystawić nowy kod z historii dla obecnego klienta po sprawdzeniu odbiorcy. Poprzedni niewykorzystany kod wygasa.
- W QR umieść losowy sekret o wysokiej entropii we fragmencie adresu, np. `/odbior#…`. Strona usuwa fragment z historii, trzyma go w pamięci i wymienia przez POST po kliknięciu **Pobierz dokument**. Samo otwarcie lub podgląd linku nie zużywa kodu. Serwer przechowuje tylko skrót sekretu.
- Jednorazowa wymiana daje telefonowi 10 minut na pobranie tego samego pliku, również przy ponowieniu lub żądaniach fragmentów PDF. Drugie urządzenie nie może zrealizować tego kodu. Zamknięcie prezentacji unieważnia niewykorzystany kod. Rozpoczęte pobieranie może się dokończyć. Awaryjne odwołanie unieważnia też sesję telefonu.
- Kto widzi aktywny QR, może próbować odebrać dokument. Ustaw tablet przodem do klienta. Bez zewnętrznych generatorów QR, analityki, indeksowania, danych klienta w URL i logowania sekretów. Odpowiedzi prywatne z `no-store`, `no-referrer` i ograniczeniem prób. Kopii już zapisanej na telefonie nie można zdalnie usunąć.

## 4. Implementacja w obecnej aplikacji

| Obszar | Zakres |
|---|---|
| Wypożyczenia | Wydziel wspólny model treści z `src/components/loans/receipt.tsx` i `snapshot(loan, version)` w `src/lib/loans/model.ts`. W `register.tsx` dodaj akcje i status podpisu. Serwer pobiera dane po ID i wersji. Druk i tablet korzystają z jednego modelu. |
| Podpis | Wydziel komponent dotykowy na podstawie `src/components/installations/client-acceptance-page.tsx`. Wykorzystaj wzorce z `acceptance-protocol.ts` i `acceptance-pdf.ts`. Zachowaj osobne reguły biznesowe Montaży. Obsłuż obrót tabletu, wyczyszczenie, pusty podpis i podwójne kliknięcie. |
| PDF | Obecne jsPDF, sharp i qrcode wystarczą do części zadań. Przed wyborem narzędzia do odczytu i składania obcych PDF wykonaj próbę na rzeczywistych eksportach. Renderuj bez skryptów, zewnętrznych odwołań i załączników, z limitami pamięci, czasu i rozdzielczości. Na tablecie ładuj strony stopniowo. |
| Dostęp | W `src/proxy.ts` dopuść tylko konkretne trasy parowania, tabletu i odbioru poza logowaniem pracownika. Każdy odczyt pliku i zapis ma własną kontrolę na serwerze. Oddziel sesje urządzenia, telefonu i pracownika. Waliduj Origin i zabezpiecz operacje zmieniające stan przed CSRF. |
| Synchronizacja | Na start krótkie zapytania HTTPS co 2 sekundy podczas pracy i co 5 sekund w gotowości. Zwracaj numer wersji stanu, bez przesyłania całego PDF w pętli. Po wybudzeniu sprawdź stan przed pokazaniem treści. Brak odpowiedzi przez 15 sekund zasłania dokument i blokuje podpis. Panel rozróżnia „wysłano” i „wyświetlono” po potwierdzeniu tabletu. |
| Przechowywanie | Prywatne pliki poza katalogiem publicznym. Sprawdź możliwość użycia istniejącego magazynu prywatnego z osobnym zakresem. Alternatywnie trwały katalog pod /data z własnym backupem. Zweryfikuj miejsce, odtworzenie i dostęp. Kopia SQLite sama nie zawiera plików. |

### Dane i spójność

Dodać migrację Prisma z nowymi tabelami i zachować dotychczasową historię wypożyczeń. Poniższe nazwy są robocze.

- `DisplayStation` — salon, nazwa, urządzenie, ostatni kontakt, unieważnienie, aktywna prezentacja i numer rewizji.
- `DisplayPairing` — wyzwanie, skrót kodu, termin, licznik prób, wykorzystanie.
- `CustomerDocument` — salon, autor, źródło, opcjonalne ID wypożyczenia i wersja, cel, pliki oryginału i podglądu, skróty, poprzednia wersja.
- `DisplaySession` — stanowisko, dokument, pracownik, stan, rewizja, czas otwarcia, wygaśnięcia i zamknięcia.
- `DocumentConfirmation` — unikalna sesja, osoba podpisująca, dokładne oświadczenie, skrót prezentowanej wersji, czas serwera, stan tworzenia PDF, prywatny plik wynikowy i jego skrót.
- `DownloadGrant` — dokument, wersja, skrót sekretu, ważność, realizacja, sesja pobrania i odwołanie.
- `DisplayEvent` — kto, gdzie, kiedy i co zrobił, bez obrazów podpisów, pełnych danych klienta i treści plików w logach.

**Przebieg prezentacji**

Przygotowana → wysłana → wyświetlona → oczekuje na podpis → zapis PDF → gotowa → zamknięta. Sesję może też zakończyć prośba o poprawkę, odmowa, anulowanie lub upływ czasu. Dostępność urządzenia jest osobnym stanem.

**Zapis odporny na ponowienie.** W krótkiej transakcji porównaj sesję, rewizję, źródło i skrót treści. Zablokuj ponowne podpisanie tej samej sesji. Tworzenie PDF wykonaj poza transakcją SQLite. Oznacz dokument jako gotowy dopiero po sprawdzeniu pliku wynikowego. Przy awarii wznów zapis z tym samym identyfikatorem. Nie pokazuj sukcesu ani QR przed zapisem. Tymczasowy obraz podpisu usuń po złożeniu dokumentu. Nie twórz biblioteki podpisów do ponownego użycia.

**Prywatność.** Tryb jednej aplikacji na tablecie, bez zapamiętywania formularzy i pobierania PDF na urządzenie salonowe. Po 3 minutach bezczynności ostrzeż klienta i pozwól wydłużyć sesję. Po zakończeniu usuń treść, roboczy podpis i lokalne odwołania do plików. Propozycja sprzątania niepodpisanych plików roboczych po 24 godzinach. Okres archiwizacji podpisanych dokumentów, treść oświadczeń i zasady udostępnienia kopii zatwierdzić przed pilotażem. Podpis rysowany na ekranie traktujemy jako zapis potwierdzenia klienta. Nie deklarujemy podpisu kwalifikowanego.

## 5. Kolejność prac i kryteria odbioru

| Etap | Wynik do sprawdzenia | Szacunek |
|---|---|---|
| 0. Próba techniczna | Faktyczny tablet, obrót, przewijanie, wygaszanie, rysik, dwa przykładowe zamówienia i skan. Ustalenie magazynu i kopii. | 0,5–1 dnia |
| 1. Stanowiska | Parowanie, role, blokada zajętego ekranu, status połączenia, odwołanie i czyszczenie. | 1–2 dni |
| 2. Wypożyczenia i podpis | Wszystkie rodzaje potwierdzeń, wersje, korekty, podpis klienta, archiwalny PDF oraz dotychczasowy druk. | 2–3 dni |
| 3. Odbiór QR | Pobranie bez konta na Androidzie i iPhonie, wygasanie, ponowne wydanie i odwołanie. | 1 dzień |
| 4. Dowolny PDF | Wgrywanie, bezpieczny podgląd wszystkich stron, wybór celu, strona potwierdzenia, historia i QR. | 2–3 dni |
| 5. Pilotaż i drugi salon | Testy awarii, odtworzenie dokumentu, instrukcja, uruchomienie po jednym stanowisku. | 1–2 dni |

Łącznie orientacyjnie **8–12 dni roboczych jednej osoby**, przy działającym magazynie i standardowych eksportach PDF. Czas na obserwację pilotażu i uzgodnienia organizacyjne liczymy osobno.

### Testy przed produkcją

- Dwa salony i dwie lady jednocześnie. Pracownik z dostępem do obu zmienia salon. Próba otwarcia obcego dokumentu po ID, przejęcia zajętej lady i użycia odłączonego tabletu musi się nie udać.
- Wydanie z kaucją, biuro architektoniczne bez kaucji, przedłużenie, częściowy zwrot, osobne rozliczenie kaucji i historyczny wydruk. Porównać dane na ekranie, papierze i w PDF. Sprawdzić brak podwójnych operacji kasowych.
- Zmiana dokumentu podczas podpisu, zerwanie sieci po kliknięciu, restart aplikacji, pełny dysk, dwukrotna próba podpisu. Brak utraty zatwierdzonego dokumentu i brak fałszywego sukcesu.
- PDF wielostronicowy, skan, obrót, mały druk, znaki PL, uszkodzenie, hasło, aktywna zawartość, przekroczenie limitów. Każda strona widoczna przed podpisem. Oryginał zachowany.
- QR otwarty równocześnie na dwóch telefonach, wygaśnięcie, ponowienie pobrania i odwołanie. Porównać skrót pobranej kopii z archiwum. Po zakończeniu sprawdzić cofnięcie strony, odświeżenie i wybudzenie tabletu.
- Test regresji istniejących Montaży, publicznych linków, logowania, Biblioteki, Kasy i drukowania bez tabletu.

### Publikacja i wycofanie

1. Osobna gałąź od aktualnego main. Przegląd migracji i zależności PDF. Flaga funkcji osobno dla każdego salonu, domyślnie wyłączona. Bez masowego generowania historycznych PDF.
2. Testy automatyczne, kontrola typów, build produkcyjny. Na kopii SQLite przetestować migrację i odtworzenie przykładowego dokumentu z magazynu plików.
3. Zgodnie z procedurą WallDecor zapisać commit, digest obrazu, poprzednią wersję i kopię danych. Po zatwierdzeniu wdrożyć przez Coolify. Sprawdzić działanie po zalogowaniu, uprawnienia urządzenia i publiczny odbiór przez QR.
4. Proponowany pilotaż na jednej ladzie Puławskiej. Przez pierwsze 10 obsług sprawdzać kompletność PDF, czas prezentacji, czyszczenie i pobieranie. Dostępny wydruk awaryjny. Każde pomieszanie dokumentów lub pozostawienie danych poprzedniego klienta zatrzymuje pilotaż.
5. Po odbiorze uruchomić Jagiellońską. Przy problemie wyłączyć nowe prezentacje, unieważnić aktywne sesje i QR, zachować dostęp uprawnionych pracowników do archiwum i drukowania. W razie potrzeby przywrócić poprzedni obraz po sprawdzeniu zgodności schematu. Nie usuwać podpisanych plików.

## Decyzje do potwierdzenia przed pilotażem

| Decyzja | Proponowany punkt wyjścia |
|---|---|
| Urządzenie i miejsce | Jeden istniejący tablet z aktualną przeglądarką, stałym zasilaniem i blokadą jednej aplikacji na Puławskiej |
| Moment podpisu | Po zapisie zdarzenia, przed fizycznym wydaniem. Papier dostępny w razie awarii |
| Zakres podpisów | Podpis klienta i identyfikacja pracownika z konta. Dla zamówień oddzielne oświadczenie o akceptacji |
| Pliki i dostęp | Uzgodnić retencję, treść oświadczeń, dostęp do archiwum oraz sposób odtworzenia dokumentów |
| Dokumenty do próby | Zanonimizowane przykłady typowego zamówienia, długiego PDF i skanu z używanego programu |

Dokument jest planem. Implementacja, migracja i uruchomienie modułu wymagają osobnego zlecenia.
