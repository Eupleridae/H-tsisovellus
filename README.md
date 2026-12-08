# Hätsisovellus

Sovellus näyttää, milloin taimenen perhokalastukselle tärkeät ravintokohteet ovat aktiivisia tai lähestyvät kuoriutumista tai kutua (Etelä-Suomi, Suomen Lappi, Finnmark).

- **Suunnitelma** (mitä sovellus tekee ja miksi): https://claude.ai/artifact/SUHsdjuSURN3J9sHafuu3a
- **Lajilista ja malliparametrit**: https://claude.ai/artifact/6SryU5d3teA7E8eQF3gPhM (välilehdet Lajilista, Lajikortit, Vesimalli)
- Tämä repo: koodi, generoitu data, testiaineisto ja testit. Tänne kirjataan tekniset ratkaisut, jotka eivät muuta sovelluksen toimintaa.

## Rakenne

| Polku | Sisältö |
| --- | --- |
| `src/dates.js` | Päivämäärät kokonaislukuina (päiviä 1.1.1970 alkaen, UTC) |
| `src/model.js` | Laskentamalli puhtaina funktioina (selain ja Node) |
| `data/source/taulukko.json` | Tilannevedos taulukosta (revisio ja lukupäivä tiedostossa) |
| `scripts/generate.mjs`, `scripts/parse.mjs` | Vedos → `data/lajit.json`, `data/vesimalli.json` |
| `data/*.json` | Generoitu data. **Ei muokata käsin.** |
| `tests/*.test.mjs` | Testit (`node --test tests/*.test.mjs`) |
| `tests/fixtures/` | Open-Meteo- ja SYKE-testiaineisto |
| `tests/testisivu.html` | Hakee Open-Meteo-aineiston selaimessa (GitHub Pages) |

## Datan kulku

1. Taulukkoa muokataan Claude Docsissa. Lajikortit-välilehden sarakkeet 13a–13j ovat päivämääriksi muunnetut ikkunat ja koneluettavat laskentasäännöt (päätös 7.12.2026: muunnokset säilytetään taulukossa).
2. Claude lukee taulukon Docs-työkalulla ja tallentaa vedoksen `data/source/taulukko.json` (työkalua ei voi kutsua skriptistä).
3. `node scripts/generate.mjs` tuottaa sovelluksen datan. Skripti kaatuu, jos sarakkeet ovat siirtyneet tai solua ei voi jäsentää.

### Sarakkeiden 13a–13h muoto

- Ikkuna: `1.6.–10.7.` (keskimääräisen vuoden päivät), `koko kausi`, `PUUTTUU` tai `–` (laji ei esiinny alueella).
- Laskentasääntö: `lämpösumma`, `kiinteä`, `koko kausi`, `jäidenlähtö + 7 vrk[, kesto 7 vrk]`, `terminen kevät + ? vrk`, `vesi nousee 8 °C[, kesto 14 vrk]`, `vesi laskee 7 °C[ → 3 °C]`. Vesityypin mukaan eri sääntö: `järvi: … | joki: …`. `?` = arvo puuttuu.

## Laskentamalli (tekniset ratkaisut)

Päätökset ja kaavat ovat suunnitelmassa ja Vesimalli-välilehdellä. Toteutuksen yksityiskohdat:

- **Vertailukausi** 1991–2020, **lämpösumman pohja** 0 °C (Σ max(0, Ta)); joilla laskenta alkaa 1.3., järvillä ja koskilla (yläpuolisen) järven arvioidusta jäidenlähdöstä (päätökset 7.12.2026). Koskella lämpösumma alkaa yläpuolisen järven jäidenlähdöstä, koska koski käyttää vesimallissa järven parametreja ja jäidenlähtöä.
- **Lämpösummasiirto**: ikkunan alku- ja loppupäivän keskimääräisen vuoden lämpösumma haetaan vertailukauden keskikäyrästä (vuosien käyrien keskiarvo päivittäin); tämän vuoden ikkuna alkaa päivänä, jona kohteen lämpösumma saavuttaa saman arvon. Jos päivä on ennen keskimääräistä laskennan alkua (summa 0), ikkunaa siirretään alkupäivien erotuksella.
- **Viitepaikka** (päätös 8.12.2026): E-Suomen keskikäyrä lasketaan Jyväskylän säästä (`VIITEPAIKAT` tiedostossa `src/model.js`) kohteen omilla malliparametreilla, koska E-Suomen ikkunat perustuvat enimmäkseen Keski-Suomen lähteisiin. Etelän kohteessa ikkuna on siis tavallisenakin vuonna kalenteria aiemmin ja pohjoisemmassa myöhemmin. Lapissa ja Finnmarkissa keskikäyrä lasketaan kohteen omasta säästä. Jyväskylän keskikäyrät vesityypeittäin voi laskea valmiiksi dataan, jolloin sovelluksen ei tarvitse hakea Jyväskylän 30 vuoden säätä (vaihe 2).
- **Keskimääräinen vuosi** tallennetaan tavallisen vuoden päiväindeksillä (karkausvuonna 29.2. yhdistetään 28.2:een), jotta kalenteripäivät osuvat kohdalleen.
- **Tuleva kausi**: havaintojen ja ennusteen jälkeiset päivät täytetään kohteen ilmastonormaalilla (vertailukauden keskiarvo kalenteripäivittäin, tasoitus ±7 vrk). Tämän vuoden poikkeama siis säilyy, mutta ei kasva.
- **Jäidenlähtö**: FDD lasketaan 1.10.–28.2. (karkauspäivä ei kuulu summaan), PDD 1.3. alkaen; haku 31.8. asti.
- **Terminen kevät**: vuorokausikeskilämpötilojen summa edellisen syyskuun alusta, kevät alkaa summan minimiä seuraavana päivänä (tarkastelu 31.7. asti). Jos minimi on ennen joulukuuta, termistä talvea ei ollut ja kevään alkua ei lasketa.
- **Veden lämpötila**: alkupäivän arvo on Tw0 (järvet: jäidenlähtö, joet: 1.1. ja 0 °C), ja laskenta etenee seuraavasta päivästä. Tw ≥ 0 rajoittaa myös mallin tilaa. Vuoden päivä pv on 1-pohjainen (1.1. = 1).
- **Kynnyspäivät** määritetään keskitetystä 3 vrk keskiarvosta (kuten Vesimalli-välilehden testeissä). Laskevan veden kynnys haetaan vuoden huipun jälkeen.
- **Kynnysväli** (esim. 6–7 °C) muunnetaan välin ensimmäiseksi reunaksi: nousevassa alaraja, laskevassa yläraja (päätös 8.12.2026).
- **Tapahtumaan sidottu ikkuna** (jäidenlähtö, vesi, terminen kevät): kesto sarakkeen säännöstä, muuten kalenteri-ikkunan pituus merkinnällä "kesto arvio". Tämä on väliaikaista: särjen, ahvenen ja salakan sekä kevään surviaisten (järvet) oma kesto selvitetään tutkimusprojektissa (päätös 8.12.2026).
- **Puuttuva viive tai kynnys**: ikkunaa ei lasketa, vaan sovellus näyttää puutteen (päätökset 8.12.2026). Vaihtoehdot (johdettu viive, kalenteri siirtämättä) ovat yhä `OLETUKSET`-vakion takana testejä varten.
- **Lajin tunniste** on `L` + lajilistan rivinumero (esim. `L2`). Jos lajilistan rivejä siirretään, tunnisteet muuttuvat.

## Testit ja mallin tarkistus

```
node scripts/generate.mjs
node --test tests/*.test.mjs
node scripts/validoi.mjs       # vesi- ja jäämalli Open-Meteo-datalla vs. SYKE
node scripts/sovitus.mjs       # vesimallin testivirhe uudelleensovituksella (LOSO/LOYO)
node scripts/historiatesti.mjs # Siikakoski 1983 (Bagge 1995)
```

Testiaineisto (`tests/fixtures/testiaineisto.json`) haetaan selaimessa sivulla `tests/testisivu.html` (GitHub Pages), koska Open-Meteo ei aukea kehitysympäristöstä eikä artifaktista. Yksittäisen kohteen voi hakea uudelleen (`?vain=jyvaskyla`) ja yhdistää: `node scripts/yhdista-aineisto.mjs <tiedosto>`. Tulokset tallentuvat hakemistoon `tests/tulokset/` ja kirjataan Vesimalli-välilehden kohtiin 7–8.

### Open-Meteo-tarkistus (8.12.2026)

- Vesimalli: testivirhe Open-Meteo-datalla 0,7–1,7 °C, samaa luokkaa kuin FMI-sovituksessa. Uudelleensovitus tai a-korjaus ei parantanut, joten parametreja ei muutettu.
- Jäidenlähtö: FMI-datalla sovitetulla d:llä jäidenlähtö oli Open-Meteo-datalla E-Suomen isoilla järvillä keskimäärin 7 vrk ja pienillä 4–5 vrk myöhässä. d sovitettiin uudelleen (iso E-Suomi 125 → 89, pieni 70 → 48); testivirhe (LOLO) 2,5 ja 4,0 vrk. Pohjoisen iso järvi ennallaan.
- Siikakoski 1983 (Jyväskylän keskimääräinen vuosi, 9.12.2026): riippumattomilla lajeilla ennustettu alku 5–9 vrk ennen ensimmäistä saalisjaksoa (Halesus 44 vrk laajan kalenteri-ikkunan vuoksi), loppu osui havaittuun jaksoon (0–2 vrk). Baetiksen ja Brachycentruksen ikkunat on muunnettu samasta aineistosta, joten niiden vertailu ei ole riippumaton.
