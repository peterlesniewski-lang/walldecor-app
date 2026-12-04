# Biblioteka wzorników WallDecor

Plan z 4 grudnia 2026 r. Zakres pierwszego wydania obejmuje tapety, oba salony i odczyt sklepu. Poniższe progi oraz uprawnienia do redakcji są propozycją. Analiza objęła arkusz, kod wypożyczeń i próbę danych sklepu. Stan półek i otwarte dokumenty produkcyjne wymagają uzgodnienia przy migracji.

Aktualizacja po próbie importu. Po ujednoliceniu również spacji wewnątrz nazw powstało 1011 kart i osiem grup powtórzeń. Wynik wdrożenia opisują [instrukcja importu](../runbooks/library-import.md) oraz [integracja sklepu](../library-shop.md).

## Co zobaczy zespół

**Biblioteka** pod proponowanym adresem `/biblioteka` w obecnej aplikacji, za tym samym logowaniem. Jeden wiersz na kolekcję lub wydanie katalogu. Kolumny obejmują markę i nazwę, tagi, Puławską, Jagiellońską, sklep i ostatnią weryfikację. W salonie pokazujemy np. „1 z 2 wolny”, „brak”, „wycofany” lub „do sprawdzenia”. Kliknięcie otwiera kartę z egzemplarzami, linkami, wzorami i historią zmian. Można dodać, poprawić, przenieść i wycofać egzemplarz oraz zarchiwizować kolekcję. Przeniesienie lub wycofanie wydanego egzemplarza czeka na zwrot.

**Do uzupełnienia** to zapisane filtry tej samej listy. Dla salonu „sprawdź stan” i „rozstrzygnij duplikaty”. Dla e-commerce „mamy w salonie, brak publikacji”, „publikacja częściowa”, „brak pewnego powiązania”, „rozbieżność salonów ze stroną” i „tagi do oceny”. Każdy wynik pokazuje powód, źródło i konkretną czynność. Decyzja „nie dodajemy” wyłącza z kolejki publikacji, pozostaje widoczna z uzasadnieniem.

**Wypożyczenia** pod `/wyp` zachowują krótki formularz. Wyszukiwanie po marce, aliasie, kodzie egzemplarza, wzorze lub tagu. Domyślnie wolne w wybranym uprawnionym salonie. Można zobaczyć zajęte bez możliwości wydania. Z Biblioteki „Wypożycz” otwiera formularz z wybranym egzemplarzem i ponowną kontrolą przy zapisie. Bez edycji opisów i tagów w formularzu.

## 1. Co faktycznie przenosimy

Źródłem jest [arkusz zespołu](https://docs.google.com/spreadsheets/d/1lwOCQLBxHXrLMqxm5Yn1WggnsytHmEJ1puHmk3D90AM/edit?gid=0#gid=0). Liczby służą do porównania przy próbie. Przeliczyć na ostatecznej kopii.

| Zakres | Wynik odczytu | Reguła |
|---|---|---|
| `Tapety ` A2:A1022 (spacja w nazwie zakładki) | 1020 wierszy danych, 1019 nazw, 1012 różnych zapisów po obcięciu spacji i zmianie wielkości liter | 310 bez nazwy do wyjaśnienia. Siedem par do przeglądu. Liczba kolekcji po uzgodnieniu może się zmienić. |
| B i C | 806 wierszy z obecnością w co najmniej jednym salonie, 403 w obu | 698 potencjalnych sztuk PUL i 512 JAG. Razem 1210 przed scaleniem i potwierdzeniem. |
| B i C | 123 puste w PUL, 63 w JAG. W 7 wierszach PUL wycofany, JAG tak | Puste oznacza brak wiedzy. NIE oznacza potwierdzony w arkuszu brak. Wycofanie dotyczy danego salonu. Zachować także rekordy bez egzemplarza. |
| G | Spośród 806 pozycji 337 ma „tak”, 88 „nie”, 371 puste, 10 inne | Zachować deklarację i decyzje redakcji osobno od bieżącego wyniku sprawdzenia. |
| D–F, H–P | Cennik, ważność, pola pracy redakcyjnej, zdjęcia, odnośniki. I ma 973 puste, 45 „tak” i dwie uwagi | I zachować jako ślad pracy. Brakuje tu słownika stylów. F zachować do wyjaśnienia. Datę typu 12.2023 przechować z dokładnością do miesiąca. |
| Q–W, X–AB | Historyczny audyt menu, kandydaci na markę, frazę, folder i ścieżkę | R i T pomagają odnaleźć stronę. W zachowuje datę audytu. AC–AD pominąć jako podsumowanie. |
| [Wzorniki do dodania](https://docs.google.com/spreadsheets/d/1lwOCQLBxHXrLMqxm5Yn1WggnsytHmEJ1puHmk3D90AM/edit?gid=371219335) A1:O322 | 321 wpisów, 320 różnych nazw, wszystkie mają odpowiednik w A. W 276 przypadkach numer wskazuje inną nazwę. Trzy wpisy pasują do kilku wierszy. | Dołączyć jako zadania i źródła producenta. Zachować wszystkie uwagi. Numer wiersza wyłącznie do śledzenia pochodzenia. |
| Tkaniny, DYWANY | Inne znaczenie pól | Tkaniny w kolejnej partii po osobnym mapowaniu. Dywany poza zakresem. |

Przypadki kontrolne z zakładki Tapety

* 967 RebelWalls Dreamland ma „TAK x 2” i „TAK”. Po potwierdzeniu dwie osobne sztuki PUL i jedna JAG. Zwykłe TAK daje jedną proponowaną sztukę, rzeczywistą liczbę można skorygować.
* 644 i 658 Casamance Palatino mają sprzeczne G i wspólny trop menu 1155. Pokazać wartości obok siebie. Po scaleniu zachować oba źródła. Liczbę sztuk ustali salon, sumowanie podwoiłoby przypuszczalny stan.
* 392 Arte Lanai ma „nie” w G, a [strona kolekcji](https://walldecor.pl/pl/menu/lanai-1146.html) pokazuje wzory. To rozbieżność do wyjaśnienia. Pełność oferty wymaga porównania z listą oczekiwaną.
* 519 Wallpaper Album 7 ma trop prowadzący przez Album 6 do marki. Odrzucić takie automatyczne przypisanie. Zachowywać numery tomów, edycje i lata.

## 2. Dane i import bez podwójnego liczenia

Wspólna baza aplikacji. Poniższe nazwy encji są robocze.

| Obiekt | Odpowiedzialność |
|---|---|
| Marka, kolekcja, alias | Stałe wewnętrzne ID, typ, nazwa handlowa, wydanie, dawne nazwy, archiwum. Podobna nazwa u innej marki wymaga oddzielnego rekordu. |
| Stan salonu i egzemplarz | Deklaracja wraz z datą i osobą weryfikującą pozwala odróżnić brak od niewiedzy przy zerze sztuk. Każda sztuka ma stałe ID, krótki unikalny kod na grzbiecie, salon, stan fizyczny i historię przenosin. Kod pozostaje po zmianie salonu. |
| Powiązanie sklepu | Kolekcja może obejmować kilka węzłów lub podzbiór produktów, album może zawierać różne kolekcje. Oddzielne relacje do węzłów, wzorów i wariantów produktu. Zapisać metodę, zatwierdzenie, wyjątki i datę. |
| Zadanie redakcyjne, tag, przypisanie | Status pracy, link, komentarz, właściciel. Słownik i dowody tagów na poziomie wzoru lub kolekcji. Wszystkie egzemplarze dziedziczą opis katalogu. |
| Partia importu, rekord źródłowy, decyzja | Oryginał, skrót danych, identyfikator pliku i zakładki, adres w kopii, wynik, docelowe ID, kto i kiedy scalił lub rozdzielił. Można przejść od rekordu do wszystkich źródeł. |
| Pozycja wypożyczenia | Opcjonalny klucz egzemplarza dla zgodności z historią. Wypożyczenia są jedynym źródłem informacji o wydaniu i zwrocie. |

### Procedura jednorazowej migracji

1. **Kopia i profilowanie.** Pobrać wersjonowaną kopię tylko do odczytu z wartościami, datami, formułami, notatkami, linkami osadzonymi i oznaczeniami kolorami. Znaczenie kolorów uzgodnić z zespołem przed interpretacją. Kopię przechowywać prywatnie poza Git. Sprawdzić nagłówki i ostatni użyty wiersz, zgłosić każdą nową wartość. Nie ograniczać kolejnych odczytów do dzisiejszego zakresu.
2. **Próba w tabelach roboczych.** Zachować oryginalną pisownię, do wyszukiwania ujednolicić spacje, wielkość liter i warianty znaków. Rozpoznać producenta słownikiem aliasów. Klucz porównania obejmuje markę, kolekcję, wydanie i rodzaj. Zbieżność bez numeru lub podobieństwo tekstu daje sugestię. Nie usuwać automatycznie końcówek nazw.
3. **Uzgodnienie.** Pokazać propozycje „utwórz”, „połącz”, „zostaw osobno”, „pomiń z powodem”. Dla scalania wybierać wartości osobno dla pól, zachować aliasy, zadania i linki. Wykrywać konflikty liczby sztuk. Dodanie zadania z drugiej zakładki nigdy nie tworzy drugiej sztuki. Zapisać rozstrzygnięcia do ponownego użycia.
4. **Raport przed zapisem.** Dla każdego wiersza podać wynik i docelowe ID lub powód oczekiwania. Pokazać zmiany według salonu, nowe i scalone kolekcje, konflikty oraz brakujące linki. Eksport CSV z zabezpieczeniem przed interpretacją tekstu jako formuły. Sprawdzić bilans wszystkich 1020 i 321 pozycji na tej kopii. Konflikty można odłożyć, blokując wydanie niepewnych sztuk.
5. **Powtarzalny zapis.** Identyfikator kopii i adres w niej rozróżniają identyczne wiersze. Ponowny import tej samej partii korzysta z zapisanej mapy i transakcji. Przy nowej kopii porównać treść i wcześniejsze przypisania niezależnie od kolejności. Zmienione lub niejednoznaczne rozstrzygnąć przed aktualizacją. Brak w kolejnej kopii zgłosić, bez kasowania. Powtórka ma dać zero nowych sztuk i zadań.
6. **Spis w salonach.** Osoba z każdego salonu potwierdza liczbę, lokalizację i oznacza kody. Uwzględnić książki u klientów. Rozbieżności obsłużyć bezpośrednio w kolejce. Do wydania dopuszczać potwierdzone, sprawne i wolne sztuki.
7. **Przełączenie.** Na krótko wstrzymać zmiany arkusza, pobrać końcową różnicę i zatwierdzić raport. Od tego momentu zespół aktualizuje Bibliotekę. Arkusz pozostaje archiwum. Bez stałej synchronizacji dwukierunkowej.

## 3. IdoSell i kontrola obecności na stronie

Zacząć od odczytu. W kodzie `src` tej aplikacji nie znalazłem gotowego klienta IdoSell. Dostęp narzędzia użytego do analizy nie zapewnia dostępu aplikacji. Przed budową synchronizacji wykonać próbę serwerową z dedykowanym dostępem odczytowym. Potwierdzić w odpowiedziach zakres sklepu PL, język, identyfikatory menu, produkty, grupy wariantów, widoczność, parametry i stronicowanie. Zapisać zanonimizowany przykład i listę brakujących pól. Jeśli pole jest niedostępne, użyć sprawdzonego eksportu lub oznaczyć brak danych. Dane dostępowe wyłącznie po stronie serwera.

1. Zbudować lokalny indeks menu i produktów. Klucz węzła uwzględnia sklep, menu i ID. Produkt ma oddzielne ID. Kod i URL służą do weryfikacji. Przykładowe wyszukanie „81500” w IdoSell zwróciło trzy produkty, w tym Arte ID 46191 i dwie inne marki. Samo trafienie tekstowe jest za słabe.
2. Najpierw sprawdzić zatwierdzone powiązania, potem historyczny węzeł z arkusza, markę, tytuł, wydanie i faktyczne produkty. Automatycznie łączyć tylko jednoznaczne zgodne przypadki po walidacji pilota. Pozostałe pokazać obok kandydatów z możliwością przypięcia, odpięcia i wykluczenia. Oddzielić próbki od tapet. Odrzucać przekierowania do ogólnej kategorii.
3. Weryfikować widoczność w publicznym sklepie PL, w tym końcowy adres i przykładowe karty. Oddzielić widoczność od stanu magazynowego. Ukryty produkt, puste menu lub brak wyniku wyszukania wymagają odrębnych powodów. Przy braku pewnego mapowania pokazywać „do sprawdzenia”.
4. Pokazać **publikację** i **kompletność** osobno. Publikacja oznacza co najmniej jeden potwierdzony publiczny produkt danej kolekcji. Potwierdzony brak wymaga sprawdzenia zakresu całej kolekcji. Kompletność liczyć dopiero mając oczekiwany spis wzorów lub SKU z wydania producenta i ustaloną jednostkę. Przykład „8/12 wzorów, brakuje 4” z listą braków. Bez mianownika pokazać „widoczna, kompletność nieznana”. Osobno sygnalizować brak kart kolorów.
5. Porównać parametr sklepu „Wzornik dostępny w salonie” z potwierdzonym stałym wyposażeniem. Pokazać różnice per salon i produkt. Krótkie wypożyczenie nie zmienia wyposażenia. Ewentualny zapis do sklepu dopiero jako osobny, zatwierdzany proces z podglądem zmian.
6. Pełne odświeżanie co 7 dni. Administrator może ręcznie odświeżyć całość lub pojedynczą kolekcję. Pobierać stronami, obsłużyć limity, wznowienia i blokadę równoległych przebiegów. Publikować nowy stan po kompletnym odczycie. Zapisywać liczniki, czas, błędy i ostatni sukces. Awaria pozostawia poprzednie dane z ostrzeżeniem. Wydawanie działa z lokalnej bazy również podczas awarii sklepu.

## 4. Automatyczne tagi, od razu przydatne w salonie

**Jedna kolumna Tagi**, wewnątrz trzy grupy wielokrotnego wyboru. Styl (japandi, vintage), motyw (roślinny, geometryczny), efekt lub faktura (imitacja plecionki, haft). Podpowiedzi ze wspólnego słownika, możliwość dodania ręcznego, łączenie synonimów przez redaktora. Na liście dwa najważniejsze i licznik pozostałych. Kliknięcie filtruje. Dodatkowy filtr „bez tagów”. Nazwa marki, salon, dostępność i publikacja pozostają osobnymi filtrami.

### Próba na Arte Lanai

Odczyt publiczny po jednej karcie na wzór. Poniżej wybrane wartości lub ich skróty. To dowód dostępności informacji na kartach. Zakres zwracany przez API aplikacji pozostaje do sprawdzenia.

| Wzór i karta | Styl | Motyw | Efekt |
|---|---|---|---|
| [Kailua 81500](https://walldecor.pl/pl/products/81500-tapeta-kailua-arte-46191.html) | — | roślinny, geometryczny | imitacja plecionki |
| [Mauna 81510](https://walldecor.pl/pl/products/81510-tapeta-mauna-arte-46199.html) | japandi, naturalny | — | imitacja plecionki |
| [Maui 81530](https://walldecor.pl/pl/products/81530-tapeta-maui-arte-46209.html) | elegancki, vintage | tropikalny, roślinny | imitacja haftu |
| [Puna 81540](https://walldecor.pl/pl/products/81540-tapeta-puna-arte-46217.html) | naturalny, nowoczesny | tekstury | imitacja tkaniny |
| [Kona 81560](https://walldecor.pl/pl/products/81560-tapeta-kona-arte-46227.html) | nowoczesny, minimalistyczny | — | haftowany wzór |

Kreska oznacza brak zaobserwowanej wartości. W próbie styl występuje na 4/5 kart, motyw na 3/5, efekt na 5/5. Wyników nie ekstrapolować na inne marki.

**Jak to wykorzystać przy kliencie.** Po wpisaniu „japandi” pracownik zobaczy „Arte Lanai · pasuje Mauna” wraz z dostępnością. Dla „imitacja plecionki” zobaczy Kailua i Mauna. Filtry łączone domyślnie muszą pasować do tego samego wzoru. Dzięki temu „japandi + tropikalny” nie da fałszywego trafienia z dwóch różnych kart. Osobno można przeglądać ogólny styl kolekcji.

### Reguły i kontrola jakości

1. **Parametry.** Na pewnych powiązaniach mapować identyfikatory parametrów i wartości do słownika. Normalizować warianty nazw. Trzymać osobno wygląd i materiał. „Imitacja plecionki” nie dowodzi naturalnego rattanu. Grupować kolory po potwierdzonym ID wzoru lub zweryfikowanej mapie. Przy niepewnej grupie wstrzymać agregację.
2. **Dwa poziomy.** „Zawiera” pozwala znaleźć nawet jeden trafny wzór. „Dominujące” opisuje całą kolekcję. Proponowany start dla dominującego tagu to potwierdzony zbiór co najmniej 3 wzorów, parametr u minimum 70% wszystkich wzorów i dany tag u minimum 50% wszystkich. Pokazać licznik, pokrycie i źródła. Przy niepełnym spisie tylko sugestie. W próbie Lanai żaden pojedynczy styl nie osiąga połowy pięciu wzorów.
3. **AI uzupełnia luki.** Gdy brakuje parametrów lub całej kolekcji w sklepie, wykorzystać zatwierdzony opis producenta, materiał zespołu albo dostępne do tego celu zdjęcia wzorów. Pominąć niezweryfikowane linki i zdjęcia samej okładki jako dowód stylu całości. Model wybiera wyłącznie ze słownika, zwraca źródło, krótki powód lub „brak podstaw”. Bez nazwisk, telefonów i danych wypożyczeń. Przetwarzać tylko zmienione materiały, z limitem kosztów partii.
4. **Redakcja.** Przy sugestii pokazać pasujące wzory, dowód, metodę, datę i wersję reguły. Zatwierdź, popraw, odrzuć lub zatwierdź zaznaczone po podglądzie. Ręczne wartości mają pierwszeństwo. Odrzucenia zapamiętać, ponownie zaproponować tylko po istotnej zmianie dowodu. Zniknięcie źródła oznaczać do przeglądu. Zachować historię i cofnięcie partii. Wyszukiwanie domyślnie korzysta z zatwierdzonych i sprawdzonych automatycznych przypisań.
5. **Uruchomienie.** Pilot 30 zróżnicowanych kolekcji kilku marek, w tym mieszane albumy i pozycje bez strony. Najpierw wszystko jako propozycje. Mierzyć osobno trafność przypisań, pominięte ważne tagi, odsetek katalogów z użytecznym wynikiem i czas korekty. Po sprawdzeniu na kolejnej niezależnej próbie włączyć automat dla reguł parametrów z minimum 95% poprawnych w co najmniej 100 ocenionych przypisaniach na regułę. Przy mniejszej próbie pozostawić akceptację. Kontrolować próbkę po każdej zmianie mapowania. Sugestie AI i ogólny styl całego katalogu początkowo zatwierdza człowiek. Tagi są wewnętrzne.

## 5. Połączenie z wypożyczeniami

Punkty zmian to `prisma/schema.prisma`, migracje, `src/lib/loans/service.ts`, walidacja poleceń, formularz, rejestr, wydruk i testy integracyjne wypożyczeń. Obecny serwis tworzy unikalny `activeKey` z salonu i nazwy oraz zwalnia go przy zwrocie pozycji. Sama podmiana podpowiedzi w formularzu pozostawi tę blokadę.

* Rozszerzyć `SampleLoanItem` o opcjonalne `copyId` i kod z dnia wydania. Zachować zapisane `name`, wersje zdarzeń, kwoty i dokumenty. Zmiana nazwy lub scalenie w Bibliotece nie zmienia wydruku historycznego. Stare zamknięte wpisy mogą pozostać bez ID.
* Stan „wolny” wyliczać z potwierdzonej sztuki w obiegu bez otwartej pozycji. W tej samej transakcji sprawdzić salon, rolę, aktywność, unikalność ID na formularzu i zapisać wydanie. W migracji SQLite zastosować unikalny indeks częściowy na `copyId` dla `copyId IS NOT NULL AND returnedAtVersion IS NULL`. Sprawdzić jego zachowanie po kolejnych migracjach. Konflikt zwraca czytelny komunikat i odświeża listę bez utraty formularza.
* Dla powiązanych wydań stosować klucz `copy:<ID>` w istniejącym polu aktywnym i własną kontrolę powtórzeń po ID. Zwrot zwalnia konkretną sztukę od razu. Kaucja zwrotna, częściowe rozliczenia, domyślne 3 dni kalendarzowe z edycją, druk i obsługa kasy pozostają jak dziś.
* Przed przełączeniem przygotować mapę **otwartych pozycji** według salonu, aliasu i numeru sztuki. Uzgodnić ręcznie niejasne pozycje, również książki fizycznie u klienta. W krótkim oknie wstrzymać nowe wydania, odczytać różnicę i transakcyjnie przypiąć wciąż otwarte pozycje wraz ze zmianą klucza bez zmiany treści dokumentu. Uruchomić nowy tryb po uzgodnieniu wszystkich otwartych sztuk danego salonu. Do tego czasu salon pracuje po staremu. Bez jednoczesnego wydawania obiema ścieżkami. Serwer odrzuca stare formularze po przełączeniu.
* Brak książki na liście obsługuje szybkie zgłoszenie do Biblioteki. Uprawniony pracownik może wyszukać duplikaty, założyć i potwierdzić sztukę, wrócić do rozpoczętego formularza. Po przełączeniu każde nowe wydanie wymaga ID.
* Zachować zakres dostępu do dokumentów. ADMIN oba salony, aktywny przypisany EMPLOYEE lub MANAGER swój, INSTALLER bez dostępu. Proponuję pokazywać obu salonom łączne stany książek bez danych klientów. Zmiany własnego stanu dla kierownika i administratora, słownik, import i mapowanie sklepu dla administratora lub przydzielonego redaktora. Weryfikacja po stronie serwera przy każdym odczycie i zapisie. Historia operacji wskazuje osobę, czas i zmianę.

## 6. Kolejność realizacji i odbiór

| Etap | Kto sprawdza | Obserwowalny wynik |
|---|---|---|
| 1. Biblioteka na środowisku testowym | Kierownik | Dodaje kolekcję i dwie sztuki, zmienia nazwę, wyszukuje po aliasie, przenosi jedną sztukę, archiwizuje i przywraca. Stan utrzymuje się po restarcie. |
| 2. Import próbny i pilotaż spisu | Opiekun arkusza i oba salony | Rozlicza każdy wiersz, rozwiązuje Palatino, potwierdza Dreamland. Drugi przebieg i zmiana kolejności nie mnożą danych. |
| 3. Odczyt IdoSell i tagi z parametrów | E-commerce i sprzedawcy | Sprawdza Lanai, błędne przekierowanie, pusty węzeł i niepełną kolekcję. Odrzucenie tagu przeżywa synchronizację. Przerwany odczyt nie zeruje publikacji. |
| 4. Integracja z /wyp na kopii testowej | Oba salony | Uzgadnia stare wydania. Dwa równoległe wydania tej samej sztuki dają jeden sukces, dwóch różnych sztuk tej samej kolekcji oba przechodzą. Zwrot częściowy, kaucja i wydruk zgadzają się z rejestrem. |
| 5. Przełączenie po spisie i próbie odtworzenia | Administrator i kierownicy | Końcowa różnica arkusza i aktywnych wydań rozliczona, liczniki zgodne, brak podwójnych wydań. Monitorować błędy, świeżość i kolejki po pierwszym dniu i tygodniu. |
| 6. Uzupełnienia AI i kolejne działy | Redaktor | Porównuje skuteczność i czas z samymi parametrami. Rozszerza tylko sprawdzone reguły. Tkaniny dostają własne mapowanie. |

Etapy 2–4 można przygotowywać równolegle po ustaleniu identyfikatorów. Niedostępność sklepu lub AI nie blokuje spisu i wypożyczeń. Pierwszy użyteczny zakres obejmuje Bibliotekę, import, spis i wybór sztuki. Publikowanie do sklepu, automatyczne poprawianie kart oraz rozbudowa księgowania pozostają poza zakresem.

**Wycofanie zmian.** Migracja rozszerzająca, kopia bazy i próba odtworzenia przed przełączeniem. Oddzielne przełączniki dla importu, odczytu sklepu, tagowania i nowych wydań. Przed pierwszym wydaniem można wycofać nieużywaną partię po sprawdzeniu zależności. Po rozpoczęciu pracy zachować nowe dokumenty i zwroty. W razie awarii zatrzymać nowe wydania, pozostawić zgodny odczyt i zwroty, naprawić mapowanie z dziennika i ponownie uzgodnić. Unikać przywracania starej bazy nad nowszymi transakcjami oraz cofania do wersji obsługującej tylko nazwy.

**Bramka każdego etapu.** Wszystkie widoczne akcje działają na trwałych danych. Ukryć niedostępne funkcje. Przykłady z makiety służą wyłącznie do testów. Sprawdzić zapis ponownym odczytem, pliki pobrać i porównać treść, przetestować błędy i uprawnienia drugiej roli. Uruchomić testy jednostkowe i integracyjne, `npm run typecheck:app`, `npm run build`, walidator skutków danej operacji i scenariusz UI Playwright. Użyć izolowanej bazy. W sekcji „Dowód” dla każdego etapu zapisać wynik, liczby przed i po oraz zanonimizowany odczyt lub zrzut. Bez dowodu etap pozostaje otwarty. Po pięciu nieudanych iteracjach napraw opisać blokadę.

**Odbiór końcowy od logowania do zwrotu.** Na czystej bazie testowej administrator importuje przykładową partię przez interfejs, rozstrzyga konflikt i potwierdza powiązanie Lanai. Redaktor zatwierdza japandi dla Mauna. Sprzedawca znajduje katalog po tym tagu, wybiera wolny egzemplarz i drugą książkę, zmienia termin, przyjmuje kaucję i drukuje dokument z miejscami na podpisy. Drugi pracownik widzi zajętą sztukę. Po częściowym zwrocie tylko zwrócona książka jest wolna. Po rozliczeniu reszty i zmianie nazwy w Bibliotece ponowny wydruk zachowuje pierwotną treść. Pracownik drugiego salonu nie widzi danych klienta. Powtórzyć migrację na zabezpieczonej kopii z dawnymi dokumentami i porównać otwarte sztuki oraz salda kaucji przed i po.
