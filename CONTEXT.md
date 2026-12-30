# WallDecor

Aplikacja budżetowo-HR firmy WallDecor: finanse salonów (JAG, PUL) i całej firmy, HR, montaże.

## Language

### Koszty pracownicze

**Koszt pracodawcy**:
Pełny miesięczny koszt, jaki firma ponosi za osobę zatrudnioną na UoP/UZ lub za zarząd („brutto brutto”): wynagrodzenie brutto, składki po stronie pracodawcy, premie i dodatki. Nie obejmuje wykonawców B2B, których koszt przychodzi fakturą.
_Avoid_: koszt pracowniczy, koszty osobowe, pensja, wynagrodzenie (w kontekście wyniku firmy)

**Pasek wynagrodzenia**:
Miesięczne zestawienie dla jednej osoby: wynagrodzenie brutto i netto za dany miesiąc, widoczne dla niej na własnym koncie.
_Avoid_: payslip, odcinek płacowy

**Lista płac**:
Miesięczny dokument od kadrowej z brutto i netto (do wypłaty) każdej osoby na UoP za dany okres; źródło faktycznych kwot. Nie zawiera składek po stronie pracodawcy.
_Avoid_: payroll, zestawienie płac

**Angaż**:
Stała miesięczna kwota wynagrodzenia z umowy lub uchwały, wpisana przez ADMIN w karcie osoby. Nie obejmuje nadgodzin ani premii.
_Avoid_: pensja, stawka

**Szacunek kosztu pracodawcy**:
Koszt pracodawcy osoby za miesiąc, za który nie ma jeszcze zatwierdzonej Listy płac, używany w wyniku do czasu zatwierdzenia: koszt pracodawcy z ostatniego wcześniejszego zatwierdzonego miesiąca tej osoby (podzielony na salony według podziału obowiązującego w szacowanym miesiącu); dopiero gdy takiego miesiąca nie ma — wyliczony z Angażu i stawek składek pracodawcy.
_Avoid_: prognoza, koszt oczekiwany

**Stawka godzinowa**:
Podstawa wynagrodzenia wpisana w karcie osoby zamiast miesięcznego Angażu: kwota brutto za godzinę. Brutto miesiąca = zatwierdzone w Czasie pracy godziny × stawka; każda zatwierdzona godzina, także w sobotę i ponad normę, jest płatna tą samą stawką. Osoby na stawce godzinowej są zatwierdzane wyłącznie ręcznie.
_Avoid_: dniówka, akord, nadgodziny (przy stawce godzinowej)

**Przypomnienie przed wypłatą**:
Powiadomienie dla ADMIN-a dwa dni robocze przed ostatnim dniem roboczym miesiąca, gdy na liście płac są osoby bez zatwierdzonego rozliczenia. Wynagrodzenia wypłaca się do ostatniego dnia roboczego miesiąca, którego dotyczą.
_Avoid_: alert płacowy, termin płatności

**Miesiąc kosztu**:
Miesiąc, za który wykonano pracę; w nim Koszt pracodawcy obciąża wynik, niezależnie od terminu zapłaty składek.
_Avoid_: miesiąc wypłaty

### Ludzie w HR

**Zleceniobiorca**:
Osoba z rodzajem umowy `UZ` (umowa zlecenie). Jest pracownikiem w HR (inaczej niż Wykonawca zewnętrzny), ale nie ma nadgodzin: każda przepracowana godzina, także w sobotę i ponad dzienną normę, jest zwykłą godziną płatną tą samą stawką. Nie widzi działu Nadgodziny, nie składa wniosków o nadgodziny, a raporty pokazują u niej same godziny. Regułę wyznacza rodzaj umowy (`src/lib/hr/overtime-eligibility.ts`), nie podstawa wynagrodzenia. Karta bez wpisanego rodzaju umowy zachowuje nadgodziny.
_Avoid_: pracownik godzinowy, nadgodziny zleceniobiorcy, sobota ×2 (przy umowie zlecenie)

**Moje godziny**:
Ekran, na którym Zleceniobiorca sam wpisuje przepracowane godziny (od–do i przerwa) zamiast odbijać wejście i wyjście. Wpis czeka na zatwierdzenie; do wypłaty liczą się tylko godziny zatwierdzone. Zatwierdzonego dnia Zleceniobiorca nie zmieni ani nie usunie — poprawia go właściciel. Odrzucony dzień można poprawić i wtedy znów czeka na zatwierdzenie. Wpisywać można dni od 1. dnia poprzedniego miesiąca do dzisiaj, nigdy z wyprzedzeniem. Reguły: `src/lib/hr/own-hours.ts`.
_Avoid_: samodzielna ewidencja, karta godzin, timesheet pracownika

**Wykonawca zewnętrzny**:
Podwykonawca rozliczany fakturą za pracę, a nie pracownik: karta osoby z rodzajem umowy `B2B` (bez osobnego pola w bazie). Karta istnieje po to, żeby wykonawca miał konto instalatora i mógł być przypisany w Montażach. Widoczny tylko w zakładce „Wykonawcy” listy pracowników, w module Montaże i w Ustawienia → Użytkownicy; nie ma go w Wynagrodzeniach, Czasie pracy, Urlopach, raportach HR, strukturze ani na listach wyboru przełożonego i nie ma salda urlopowego. Karta bez wpisanego rodzaju umowy jest pracownikiem — nikt nie znika z HR przez brak danych.
_Avoid_: pracownik B2B, współpracownik

### Wynik miesiąca

**Sprzedaż netto salonu**:
Przychód netto jednego salonu za miesiąc. Pochodzi z odczytu Subiekta GT, gdy zapisana sprzedaż brutto salonu zgadza się z tym odczytem co do grosza w każdym kanale; w przeciwnym razie z netto wpisanego ręcznie dla dokładnie tej kwoty brutto. Nigdy nie jest wyliczana z brutto stawką VAT.
_Avoid_: obrót netto, podstawa netto (w rozmowie z właścicielem)

**Automat przychodów**:
Przebieg o 9:00 i 20:00, który pobiera sprzedaż z Subiekta GT i zapisuje ją jako przychody obu salonów. Bieżący i poprzedni miesiąc zawsze idą za Subiektem; starszy tylko wtedy, gdy jego kwoty pochodziły z Subiekta. Kwot wpisanych ręcznie w starszych miesiącach nie zmienia. „Odczytaj teraz” tylko pobiera dane i nie jest przebiegiem automatu.
_Avoid_: synchronizacja, import sprzedaży

**Kanał przychodu**:
Część sprzedaży salonu: Sprzedaż towaru (`SALON`) albo Montaż (`MONTAZ`). Sprzedaż internetowa jest fakturowana w Subiekcie z magazynu Puławskiej i należy do Sprzedaży towaru Puławskiej — osobny kanał Ecommerce jest wygaszony.
_Avoid_: ecommerce jako osobny kanał

**Zamknięty okres**:
Miesiąc, który ADMIN zamknął na dashboardzie, potwierdzając, że koszty miesiąca są kompletne. Koszty są potwierdzone dopiero, gdy okres jest zamknięty i żaden dokument nie czeka na decyzję. Można zamknąć tylko zakończony miesiąc i otworzyć go ponownie; zatwierdzenie lub cofnięcie zaimportowanej faktury z zamkniętego okresu wymaga potwierdzenia i otwiera okres.
_Avoid_: miesiąc zaksięgowany, zamknięcie księgowe

### Faktury dostawców i płatności

**Numer KSeF**:
35-znakowy identyfikator nadany fakturze przez KSeF (zaczyna się od NIP sprzedawcy), inny niż numer faktury nadany przez sprzedawcę. Od 1.01.2027 obowiązkowy w tytule przelewu za fakturę z KSeF. Dokument spoza KSeF (ręczny, z Subiekta, zagraniczny) go nie ma i w tytule zostaje zwykły numer faktury. Reguły: `src/lib/finance/ksef-transfer-title.ts`.
_Avoid_: numer faktury (to numer sprzedawcy), identyfikator KSeF

**Identyfikator zbiorczy**:
Jeden 35-znakowy identyfikator nadany przez KSeF dla co najmniej dwóch faktur jednego sprzedawcy; zastępuje listę numerów KSeF w tytule przelewu. Potrzebny przy więcej niż trzech fakturach w jednym przelewie i przy split payment za kilka faktur. Zostaje w KSeF na stałe — nie da się go zmienić ani usunąć.
_Avoid_: numer zbiorczy, paczka faktur

**Wyjątek od reguły dostawcy**:
Faktura sklasyfikowana ręcznie inaczej niż reguła jej dostawcy (np. dostawa na Jagiellońską od dostawcy przypisanego do Puławskiej). Reguła zostaje bez zmian i dalej kieruje kolejne faktury; zmienia ją tylko jawna akcja „Zmień regułę dostawcy”.
_Avoid_: nadpisanie reguły, korekta reguły

**Płatność do wyjaśnienia**:
Dokument oznaczony „częściowo zapłacona” albo „płatność nieustalona”. Aplikacja nie zna kwoty już zapłaconej, więc liczy go pełną kwotą w niezapłaconych i w zobowiązaniach; właściciel rozstrzyga go na „Zapłacona” albo „Niezapłacona”. Faktura z KSeF z terminem płatności i bez znacznika zapłaty nie jest do wyjaśnienia — jest do zapłaty.
_Avoid_: niepewny status, status nieustalony

**Płatność z konta**:
Oznaczenie faktury jako zapłaconej z wybranego rachunku: saldo rachunku maleje o kwotę faktury, a cofnięcie płatności zwraca ją na ten sam rachunek. Domyślnie płaci pierwszy rachunek bankowy w PLN; „Nie pomniejszaj salda” zostawia rachunki bez zmian (np. gdy saldo wpisano z banku już po przelewie). Saldo wpisane ręcznie na pulpicie pozostaje korektą ostateczną.
_Avoid_: księgowanie przelewu, wyciąg

**Rozliczenie**:
Jeden zapis tego, jak ubyło kwoty na dokumencie dostawcy: płatność (także częściowa, z kontem lub bez) albo korekta zaliczona na poczet faktury. Rozliczenia sumują się do kwoty rozliczonej; reszta to **kwota pozostała**. Każde rozliczenie można cofnąć osobno, a płatność wraca wtedy na swoje konto.
_Avoid_: rozrachunek, kompensata, zapłata

**Kwota pozostała**:
Kwota dokumentu pomniejszona o rozliczenia; to ona liczy się do zobowiązań, terminów i kwoty przelewu. Dokument oznaczony jako zapłacony nie ma kwoty pozostałej. Korekta ma kwotę pozostałą ujemną, dopóki nie zostanie zaliczona na poczet faktury albo zwrócona przez dostawcę.
_Avoid_: saldo faktury, niedopłata

**Karta dostawcy**:
Widok jednego dostawcy: jego dokumenty ze skrzynki KSeF, kwota do zapłaty, zaległości i historia płatności. Dostawcę wyznacza NIP (także unijny), a przy jego braku nazwa. Z karty można zaznaczyć faktury do przelewu, zapisać płatność częściową, zaliczyć korektę na poczet faktury i cofnąć rozliczenie.
_Avoid_: kartoteka kontrahenta, konto rozrachunkowe

**Saldo z banku**:
Saldo rachunku bankowego wpisane ręcznie na pulpicie na podstawie banku; punkt odniesienia dla wszystkiego, co aplikacja policzy później. Od tej chwili **Płatności z konta** je pomniejszają, a wpływów aplikacja nie zna, więc do następnego wpisu saldo pokazuje mniej pieniędzy, niż jest, nigdy więcej. Pulpit pokazuje datę wpisu i sumę faktur zapłaconych od tego czasu, a po ponad trzech dniach prosi o aktualne saldo.
_Avoid_: saldo księgowe, stan konta na żywo

**Faktura ignorowana**:
Faktura, która trafiła do KSeF, ale nie dotyczy działalności firmy. Zostaje na liście wyszarzona, poza klasyfikacją i kosztami, i można ją przywrócić. Nie liczy się do niezapłaconych dokumentów, terminów płatności ani zobowiązań.
_Avoid_: faktura usunięta, faktura ukryta

### Koszty bez faktury

**Umowa kosztowa**:
Stała umowa, za którą spółka co miesiąc płaci bez faktury VAT (np. najem placu od osoby prywatnej); jej kwota jest kosztem stałym w każdym miesiącu obowiązywania.
_Avoid_: umowa dodatkowa, koszt ręczny, czynsz (jako nazwa ogólna)

### Montaże

**Protokół odbioru prac**:
Zapis prac jednego rodzaju wykonanych podczas jednej wizyty, także w kilku pomieszczeniach, oraz stanowiska klienta: odbioru, odbioru z uwagami albo odmowy odbioru.

**Protokół jednostronny**:
Oświadczenie wykonawcy o wykonanych pracach i okolicznościach braku potwierdzenia klienta. Nie oznacza odbioru prac przez klienta.
