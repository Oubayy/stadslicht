# Stadslicht

Samen studeren met één gedeelde timer. Elke gefocuste minuut is een raam dat aangaat, elke sessie is een gebouw, en samen bouwen jullie een stad.

**De site:** <https://oubayy.github.io/stadslicht/>

De site staat al op GitHub. Je moet nog drie dingen doen. Alles is gratis en je doet het één keer.

---

## Stap 1. Zet de site aan

1. Open deze repository op GitHub en ga naar **Settings**, dan links naar **Pages**.
2. Kies bij **Source** voor **Deploy from a branch**. Kies bij **Branch** voor `main` en `/ (root)`. Klik op **Save**.
3. Wacht één of twee minuten. Daarna werkt <https://oubayy.github.io/stadslicht/>.

De site draait nu in proefmodus: alles blijft op je eigen toestel. Voor samen studeren heb je stap 2 nodig.

## Stap 2. Maak de database (zodat jullie echt samen zijn)

GitHub kan alleen de site zelf tonen. Voor de gedeelde timer, muziek en minuten is een kleine online database nodig: Firebase, van Google.

1. Ga naar <https://console.firebase.google.com> en log in met je Google-account.
2. Klik op **Create a project** (Project maken). Noem het `stadslicht`. Google Analytics mag je uitzetten.
3. Open in het menu links **Databases & Storage** (in oudere versies **Build**) en kies **Realtime Database**. Let op: niet Firestore.
4. Klik op **Create database**. Kies als locatie **Belgium (europe-west1)** en daarna **Start in locked mode**.
5. Open het tabblad **Rules** (Regels). Wis alles wat er staat, plak de volledige inhoud van [`firebase-regels.json`](firebase-regels.json) erin en klik op **Publish** (Publiceren). Sla deze stap niet over: deze regels zorgen dat alleen wie jullie kamercode kent, jullie minuten ziet.
6. Open het tabblad **Data**. Bovenaan staat een link die eindigt op `firebasedatabase.app`. Kopieer die.
7. Open hier op GitHub [`config.js`](config.js), klik op het potloodje en plak de link tussen de aanhalingstekens:

   ```js
   DATABASE_URL: "https://stadslicht-1234-default-rtdb.europe-west1.firebasedatabase.app",
   ```

   Klik op **Commit changes** en wacht een paar minuten.

## Stap 3. Nodig je vriend uit

1. Open de site, kies wie je bent en klik op **Naar binnen**.
2. Klik rechtsboven op **Nodig uit** en stuur de link naar je vriend. Daar zit jullie kamercode al in.

Op je telefoon kun je de site op je beginscherm zetten via het deelmenu van je browser.

---

## Goed om te weten

- **De kamercode is jullie wachtwoord.** Wie hem heeft, ziet jullie minuten en kan de timer bedienen. Zet hem dus niet op GitHub. Noteer hem ergens: met de code kom je op elk toestel terug bij jullie geschiedenis.
- **De site is openbaar, dus de muziekbestanden ook.** Iedereen met de link naar je GitHub kan ze downloaden. Zet ze alleen online als de maker dat goed vindt. Liever niet? Verwijder de drie `muziek-…mp3`-bestanden en haal hun regels weg uit `config.js`. YouTube-links blijven gewoon werken.
- **Namen veranderen** doe je in `config.js`. Doe dat vóór jullie eerste sessie, want de minuten hangen aan de naam.
- **Iets aangepast op GitHub?** Het kan tot tien minuten duren voor je de nieuwe versie ziet. Ctrl + F5 (Mac: Cmd + Shift + R) helpt.

## Werkt er iets niet?

| Wat je ziet | Wat je doet |
| --- | --- |
| "Proefmodus, alleen op dit toestel" | `DATABASE_URL` in `config.js` is nog leeg. Zie stap 2. |
| "Geen toegang tot de database" | De regels zijn niet gepubliceerd. Doe punt 5 van stap 2 opnieuw. |
| "Verbinden…" blijft staan | De link in `config.js` klopt niet helemaal. Kopieer hem opnieuw. |
| "Typfout in config.js" | Er ontbreekt een aanhalingsteken of komma. |
| Muziek speelt niet na het openen | Klik één keer ergens op de pagina. Browsers wachten daarop. |
| Een YouTube-video speelt niet | De maker staat dat niet toe op andere sites. Kies een andere. |
| 404 op je link | Wacht nog even, of controleer stap 1. |
