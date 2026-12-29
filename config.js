// ─────────────────────────────────────────────────────────────
//  Dit is het ENIGE bestand dat je zelf moet aanpassen.
//  Laat de aanhalingstekens "..." altijd staan.
// ─────────────────────────────────────────────────────────────
window.STADSLICHT = {

  // Plak hier de link van je Firebase-database (zie README, stap 1).
  // Voorbeeld: "https://stadslicht-1234-default-rtdb.europe-west1.firebasedatabase.app"
  // Zolang dit leeg is, draait de site in proefmodus: alles blijft op je eigen toestel.
  DATABASE_URL: "",

  // Jullie twee namen.
  NAMEN: ["OB", "Yilmaz"],

  // De muziek die klaarstaat. Alle drie komen uit jouw audiobestand.
  // YouTube-links voeg je gewoon in de site zelf toe.
  MUZIEK: [
    { naam: "Focusmuziek 1", bestand: "muziek-1.mp3" },
    { naam: "Focusmuziek 2", bestand: "muziek-2.mp3" },
    { naam: "Focusmuziek 3", bestand: "muziek-3.mp3" },
    { naam: "3-hour study with me", youtube: "https://www.youtube.com/watch?v=74cOUSKXMz0" }
  ]

};
