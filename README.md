# Stadslicht

Samen studeren met één gedeelde timer. Elke gefocuste minuut is een raam dat aangaat, elke sessie is een gebouw, en samen bouwen jullie een stad.

**De site:** <https://oubayy.github.io/stadslicht/>

Geen account en geen database nodig: jullie browsers praten rechtstreeks met elkaar.

---

## Stap 1. Zet de site aan (één keer)

1. Open deze repository op GitHub en ga naar **Settings**, dan links naar **Pages**.
2. Kies bij **Source** voor **Deploy from a branch**. Kies bij **Branch** voor `main` en `/ (root)`. Klik op **Save**.
3. Wacht één of twee minuten. Daarna werkt <https://oubayy.github.io/stadslicht/>.

## Stap 2. Nodig je vriend uit

1. Open de site, kies wie je bent, klik op **Nieuwe code** en dan op **Naar binnen**.
2. Klik rechtsboven op **Nodig uit** en stuur de link naar je vriend. Daar zit jullie kamercode al in.

Meer is het niet. Je vriend opent de link, kiest zijn naam en is binnen. Daarna onthoudt de site dat.

Op je telefoon kun je de site op je beginscherm zetten via het deelmenu van je browser. Vraagt hij daar nog eens om de kamercode? Plak dan jullie uitnodigingslink of de code.

---

## Zo werkt het samen

- **Jullie zien elkaar als jullie de site allebei open hebben.** Dan lopen timer, muziek en minuten gelijk.
- **Ben je alleen online?** Dan kun je gewoon studeren en je minuten invullen. Ze komen bij je vriend aan zodra jullie de site weer samen open hebben.
- **Jullie geschiedenis staat in jullie eigen browsers**, bij allebei een volledige kopie. Wist een van jullie zijn browser, dan komt alles terug van de ander. Wissen jullie het allebei, dan is het weg.
- **Een nieuwe telefoon of laptop** krijgt de geschiedenis zodra een toestel dat ze al heeft ook online is. Kies op elk toestel dezelfde naam en gebruik dezelfde kamercode.
- **iPhone, iPad en Mac:** Safari wist gegevens van sites die je een week niet gebruikt. Zet de site op je beginscherm, dan gebeurt dat niet zomaar. Is er toch iets weg, dan komt het terug zodra je vriend online is.

## Goed om te weten

- **De kamercode is jullie wachtwoord.** Wie hem heeft, ziet jullie minuten en kan de timer bedienen. Zet hem dus niet op GitHub en stuur de uitnodigingslink alleen naar je vriend. Je vindt de code terug bij **Instellingen**.
- **Jullie minuten staan niet op GitHub** en ook niet op een server. Openbare doorgeefluiken helpen de browsers elkaar te vinden, maar zien je kamercode en minuten niet.
- **De site is openbaar, dus de muziekbestanden ook.** Iedereen met de link naar je GitHub kan ze downloaden. Zet ze alleen online als de maker dat goed vindt. Liever niet? Verwijder de drie `muziek-…mp3`-bestanden en haal hun regels weg uit `config.js`. YouTube-links blijven gewoon werken.
- **Namen veranderen** doe je in `config.js`. Doe dat vóór jullie eerste sessie, want de minuten hangen aan de naam.
- **Iets aangepast op GitHub?** Het kan tot tien minuten duren voor je de nieuwe versie ziet. Ctrl + F5 (Mac: Cmd + Shift + R) helpt.

## Werkt er iets niet?

| Wat je ziet | Wat je doet |
| --- | --- |
| Een sessie staat niet in de lijst | Klik onder **Vandaag** op **Sessie toevoegen die ontbreekt**. Daarna vullen jullie allebei je minuten in. |
| Je vriend blijft op "Niet hier" staan | Hebben jullie de site allebei open, met dezelfde kamercode? Kijk bij **Instellingen**. Herlaad daarna allebei de pagina. |
| "Netwerk blokkeert" | Sommige netwerken van scholen, bedrijven en telefoonproviders laten geen rechtstreekse verbinding toe. Probeer een ander netwerk of een hotspot. Blijft het gebeuren, gebruik dan Firebase (hieronder). |
| "Geen verbinding" | Je hebt geen internet, of het netwerk blokkeert de doorgeefluiken. Alleen studeren werkt wel. |
| "Even verbinden…" na een klik | Normaal: de site kijkt eerst een paar tellen of je vriend al bezig is. |
| "Typfout in config.js" | Er ontbreekt een aanhalingsteken of komma. |
| Muziek speelt niet na het openen | Klik één keer ergens op de pagina. Browsers wachten daarop. |
| Een YouTube-video speelt niet | De maker staat dat niet toe op andere sites. Kies een andere. |
| 404 op je link | Wacht nog even, of controleer stap 1. |

## Extra: toch met een database (Firebase)

Alleen nodig als rechtstreeks verbinden bij jullie niet lukt, of als je de geschiedenis online wilt bewaren. Het is gratis, een van jullie doet het één keer.

1. Ga naar <https://console.firebase.google.com>, log in met je Google-account en klik op **Create a project**.
2. Open links **Databases & Storage** (in oudere versies **Build**) en kies **Realtime Database**, niet Firestore.
3. Klik op **Create database**, kies **Belgium (europe-west1)** en **Start in locked mode**.
4. Open het tabblad **Rules**, vervang alles door de inhoud van [`firebase-regels.json`](firebase-regels.json) en klik op **Publish**. Sla dit niet over: hierdoor ziet alleen wie de kamercode kent jullie minuten.
5. Kopieer bij **Data** de link die eindigt op `firebasedatabase.app`.
6. Open hier op GitHub [`config.js`](config.js), klik op het potloodje, plak de link tussen de aanhalingstekens bij `DATABASE_URL` en klik op **Commit changes**.

Minuten die al in jullie browsers staan, verhuizen niet vanzelf mee.
