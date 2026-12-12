# Spis i druk etykiet

W Bibliotece otwórz Inwentaryzację i wybierz salon. Przy jednym przypisaniu salon otworzy się sam. Postęp obejmuje wszystkie aktywne karty, również te ze stanem zerowym. Dane z arkusza są wskazówką.

1. Wybierz producenta. Licznik pokazuje łączną liczbę egzemplarzy salonu, w tym wypożyczenia z kodem i naprawy. Sprawdź osobno widoczne wydania ręczne. Uwzględnij je w sumie tylko raz.
2. Ustaw liczbę przyciskami − i +. Zapisz pojedynczy wynik lub widoczną stronę (do 50 kart). Same zmiany licznika znikają po opuszczeniu strony. Nową kartę można dodać w spisie.
3. Pracownik przekazuje wynik. Kierownik macierzystego salonu lub administrator wybiera „Do zatwierdzenia”. Ich zapis zatwierdza stan i nadaje kody nowym sztukom. Przy częściowym braku kilku egzemplarzy wskaż na karcie konkretne kody do wycofania. Naprawy i aktywne wypożyczenia są chronione.
4. Wybierz widok „Zatwierdzone”. Drukuj stronę, kolekcję lub pojedynczy kod na karcie. Sprawdź salon i kod przed naklejeniem. Po zmianie salonu wydrukuj opis ponownie.
5. Ustaw wymiary naklejki w mm. Na rolce każda strona PDF odpowiada jednej sztuce. A4 mieści 27 sztuk do wycięcia. Ustaw skalę 100%, zerowe marginesy i wyłącz nagłówki. W aplikacji drukarki Bluetooth można użyć PNG z podglądu, jeśli obsługuje import obrazów. Najpierw sprawdź jeden wydruk telefonem.
6. Po spisie administrator może osobno włączyć wymóg kodów w każdym salonie. Przypisuje wtedy tylko otwarte pozycje bez kodu. Po zeskanowaniu QR zalogowany pracownik sprawdzi stan i może przejść do wydania dostępnej sztuki. Sam skan niczego nie wypożycza.

## Etykiety dla całego producenta

W **Kolekcjach** wybierz producenta i salon, następnie **Drukuj etykiety QR**. Zaznacz pojedyncze karty albo **Zaznacz wszystkie wyniki**. Wybór obejmuje też kolejne strony. Sprawdź liczbę sztuk dla salonu i otwórz **Etykiety QR**.

Każdy egzemplarz ma własną etykietę. Domyślnie druk obejmuje potwierdzone sztuki, także wypożyczone i w naprawie, zgodnie z filtrami. Opcja **Uwzględnij też kody do sprawdzenia** pozwala przygotować naklejki przed zakończeniem spisu. Druk nie potwierdza stanu i nie tworzy brakujących egzemplarzy.

Przy dodawaniu karty wybierz producenta z listy albo ostatnią opcję **Dodaj nowego producenta**. Po zapisaniu karty marka pojawi się na liście.

## Zdjęcia okładek

W spisie lub na karcie wybierz „Dodaj okładkę”. Zrób zdjęcie tylnym aparatem telefonu albo wybierz plik. Sprawdź podgląd i naciśnij „Zapisz okładkę”. Zmianę liczby sztuk zapisz osobno. Widok „Egzemplarze bez zdjęcia” ułatwia fotografowanie kolejnych katalogów. Po dodaniu zdjęcia karta znika z tego widoku, chyba że jest na niej niezapisana liczba sztuk.

Zdjęcie jest wspólne dla wszystkich egzemplarzy kolekcji w obu salonach. Każdy pracownik z dostępem do Biblioteki może je dodać lub zastąpić. Administrator może usunąć zdjęcie na karcie kolekcji. Historia zapisuje autora i czas zmiany. Poprzedniej wersji zdjęcia nie można przywrócić w panelu.

Miniatury pojawiają się w Bibliotece, spisie i wypożyczeniach. Pełny podgląd jest dostępny na karcie i po zeskanowaniu QR. Przy wpisach ręcznych aplikacja pokazuje miniaturę tylko przy jednoznacznym dopasowaniu pełnej nazwy. Nie zmienia przypisań, kaucji ani wydruków. W Bibliotece filtr „Bez zdjęcia okładki” obejmuje też karty bez zarejestrowanych sztuk.

Zdjęcia są dostępne po zalogowaniu. Aplikacja zapisuje dwie pomniejszone wersje WebP bez metadanych w osobnej tabeli SQLite. Kopie bazy zawierają zdjęcia i będą rosły wraz z liczbą okładek. Oryginał pozostaje poza aplikacją. Jeśli telefon nie odczyta pliku HEIC, użyj aparatu lub wybierz JPG.

## Skanowanie telefonem w wypożyczeniach

W trybie przejściowym w obu salonach można na jednym dokumencie wybrać potwierdzony egzemplarz oraz dodać pozycje po nazwie z Biblioteki lub ręcznie. Przy nazwach sprawdź obecność i wcześniejsze wydania, zwłaszcza zapisane inną pisownią. Pozycja bez kodu nie rezerwuje konkretnej sztuki.

Gdy salon ma potwierdzone egzemplarze, otwórz **Nowe wypożyczenie → Skanuj wzorniki**.
Zezwól na aparat i pokazuj kolejno pojedyncze etykiety. Sprawdź licznik i wybierz **Dodaj**.
Możesz też uzupełnić listę ręcznie. Obraz pozostaje na urządzeniu.

Przy odbiorze wybierz **Zwrot z QR**. Pierwszy kod wskazuje dokument. Zeskanuj pozostałe oddawane
egzemplarze z tego dokumentu i wybierz **Do zwrotu**. Możesz również użyć **Skanuj zwrot**
w otwartym formularzu. Sprawdź zaznaczenia i rozlicz kaucję. Dopiero zapis zmienia stan.
Każdy dokument rozlicz osobno. Pozycje bez przypisanego egzemplarza zaznacz ręcznie.

## Potwierdzanie z listy

W **Kolekcjach** administrator oraz kierownik swojego salonu mogą potwierdzić pojedynczy kod lub rozwinąć **Zmień stan**. Przeniesienie do innego salonu pozostaje na karcie. Potwierdzenie oznacza, że sztuka nadaje się do wydania. Pełny spis salonu zatwierdza się oddzielnie.

Aby potwierdzić grupę, wybierz jeden salon i ewentualnie producenta. Kliknij **Potwierdź wiele**. Zaznacz konkretne kody lub wszystkie wyniki, także poza widoczną stroną. Przed zapisem sprawdź salon i liczbę sztuk. Wybór obejmuje tylko widoczne w filtrach egzemplarze do sprawdzenia. Pomija otwarte wydania, kolizje z nazwami ręcznymi, karty z uwagami do rozstrzygnięcia i pozostałe stany. Jeśli ktoś zmieni wybraną kartę, odśwież listę i ponów wybór. Cała grupa zapisuje się razem.

## Ważność i koszt

Przy dodawaniu karty można podać ostatni dzień ważności kolekcji oraz koszt jednej sztuki w złotych. Administrator może zmienić lub wyczyścić te dane w sekcji **Dane kolekcji**. Pusta kwota oznacza brak informacji, zero oznacza bezpłatny wzornik. Koszt jest wspólny dla obu salonów i nie zmienia kaucji. Filtr widoku rozróżnia kolekcje ważne, po terminie i bez daty. Upływ terminu nie wycofuje egzemplarzy.

## Koszyk, zwroty i regały

1. W **Bibliotece → Kolekcje** wybierz Puławską lub Jagiellońską. Wybierz **Do koszyka** przy egzemplarzu albo **Skanuj do koszyka** i zeskanuj kolejne etykiety. Kliknij licznik koszyka, żeby zobaczyć listę i usunąć pomyłki.
2. **Wypożycz** otwiera wspólny formularz dla maksymalnie 100 pozycji. W trybie przejściowym kolekcja oczekująca na potwierdzenie bez gotowej sztuki może być dodana po nazwie. Przed wydaniem sprawdź fizyczną dostępność. Pozycja oznaczona „bez kodu” nie jest powiązana z konkretnym QR.
3. Koszyk zapamiętuje identyfikatory w bieżącej karcie przeglądarki osobno dla pracownika i salonu. Zmiana filtrów, odświeżenie i anulowanie formularza zachowują wybór. Koszyk nie rezerwuje egzemplarzy. Wydanie ponownie sprawdza dostępność i po udanym zapisie czyści użyty koszyk.
4. Przy wypożyczonym egzemplarzu widać aktualny termin zwrotu. Po zwrocie częściowym data pozostaje tylko przy sztukach nadal u klienta. Dla wpisów bez kodu termin sprawdź w rejestrze.
5. Na karcie egzemplarza wybierz **Przypisz regał**. Z listy możesz też wybrać salon, przefiltrować kolekcje, użyć **Przypisz regał**, zaznaczyć wiele sztuk i zapisać np. „A-03”. Pusta wartość usuwa przypisanie po potwierdzeniu. Przeniesienie egzemplarza do drugiego salonu czyści regał. Lokalizację można wyszukać, a filtr **Bez regału** pomaga uzupełnić braki.

## Przypomnienia i historia kontaktu

W **Wypożyczenia → Przypomnienia** znajdziesz wypożyczenia z terminem jutro, dziś i po terminie, jeśli część wzorników nadal jest u klienta. Wybierz wypożyczenie i rozwiń **Przypomnienie SMS**. Użyj **Otwórz SMS** na telefonie lub **Kopiuj tekst** na komputerze. Sprawdź numer i treść, wyślij wiadomość w telefonie i dopiero wtedy wybierz **Oznacz SMS jako wysłany**. Aplikacja sama nie wysyła wiadomości.

Po odnotowaniu SMS-a lub rozmowy wypożyczenie znika z przypomnień do końca dnia dla tego terminu. Sama notatka pozostawia je na liście. Historia jest widoczna dla zespołu w rejestrze i nie trafia na potwierdzenie klienta. W opcji **Zmień termin** skróty **+3 dni** i **+7 dni** liczą czas od dotychczasowego terminu, a przy zaległości od dzisiaj. Sprawdź nową datę i kliknij **Zapisz**.
