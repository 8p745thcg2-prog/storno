// ============================================================================
// STORNO SUTARČIŲ ŠABLONAI IR PDF GENERAVIMAS
// ============================================================================
// 1. STANDARTINĖ STORNO SUTARTIS (STANDARD_CONTRACT_TEMPLATE, v3):
//    Išsami, Lietuvos Respublikos teisės aktus (LR CK, LR FAĮ, MAĮ, BDAR 28 str.,
//    eIDAS) atitinkanti 12 skyrių buhalterinės apskaitos paslaugų sutartis su
//    automatiškai įrašomais šalių, apimties, kainos ir terminų duomenimis.
// 2. BUHALTERIO SAVO SĄLYGŲ PDF + UŽSAKYMO SPECIFIKACIJA (PRIEDAS Nr. 1):
//    renderCustomOrderAppendix sugeneruoja oficialų Priedą Nr. 1 su apimtimi,
//    kaina, nuostatų pirmenybės tvarka ir platformos statusu (be vidinės Storno
//    komisinio sąlygos) bei per pdf-lib sujungia jo puslapius su buhalterio
//    įkeltu PDF failu į vieną vientisą pasirašomą PDF dokumentą.

import { PDFDocument } from 'pdf-lib';
import { PdfDoc } from './pdf.js';

export const STORNO_OPERATOR = {
  brand: 'Storno',
  name: 'Viktorija Andrulytė',
  legalForm: 'Individuali veikla, pažyma Nr. 1455349',
  email: 'info@storno.lt',
  phone: '+370 641 11306',
  domain: 'storno.lt',
};

export const DEMO_PARTNER = {
  name: 'UAB „Tiksli apskaita“ (pavyzdinis teikėjas)',
  legalForm: 'UAB',
  code: '300000000',
  vat: 'LT100000000000',
  address: 'Gedimino pr. 1, LT-01103 Vilnius',
  representative: 'Vardenis Pavardenis',
  position: 'direktorius',
  basis: 'įstatus',
  email: 'info@storno.lt',
  phone: '+370 641 11306',
  bank: 'LT00 0000 0000 0000 0000',
};

// Galimi {{...}} šablono kintamieji standartinei Storno sutarčiai:
// {{contract_number}}, {{contract_date}}, {{partner_party_line}}, {{client_party_line}},
// {{partner_name}}, {{client_name}}, {{scope_summary}}, {{monthly_price_eur}},
// {{annual_price_text}}, {{start_date}}, {{operator_full}}, {{operator_email}}, {{operator_phone}}
export const STANDARD_CONTRACT_TEMPLATE = {
  version: 'storno-standard-v3',
  title: 'BUHALTERINĖS APSKAITOS PASLAUGŲ SUTARTIS',
  preamble:
    '{{partner_party_line}} (toliau – Paslaugų teikėjas), ir {{client_party_line}} (toliau – Klientas), toliau kartu vadinamos Šalimis, o kiekviena atskirai – Šalimi, vadovaudamosi Lietuvos Respublikos civiliniu kodeksu, Lietuvos Respublikos finansinės apskaitos įstatymu ir kitais galiojančiais Lietuvos Respublikos teisės aktais, sudarė šią buhalterinės apskaitos paslaugų sutartį (toliau – Sutartis):',
  sections: [
    {
      id: 'subject_and_scope',
      title: 'SUTARTIES DALYKAS IR PASLAUGŲ APIMTIS',
      items: [
        'Paslaugų teikėjas įsipareigoja už atlyginimą nuolat tvarkyti Kliento finansinę ir mokestinę apskaitą pagal Lietuvos Respublikos finansinės apskaitos įstatymą, Verslo apskaitos standartus (VAS) arba kitus Klientui taikomus apskaitos standartus bei Lietuvos Respublikos mokesčių teisės aktus, rengti ir teikti privalomas mokestines deklaracijas bei finansines ataskaitas (toliau – Paslaugos), o Klientas įsipareigoja laiku teikti pirminius apskaitos dokumentus, būtiną informaciją ir mokėti šioje Sutartyje nustatytą atlyginimą.',
        'Suderinta pradinė Paslaugų apimtis pagal Kliento platformoje storno.lt pateiktus duomenis: {{scope_summary}}. Paslaugų teikimo pradžios data: {{start_date}}.',
        'Paslaugų teikėjas tvarko Kliento finansinę apskaitą išimtinai už laikotarpį nuo 1.2 punkte nurodytos paslaugų teikimo pradžios datos ({{start_date}}). Ankstesnių ataskaitinių laikotarpių apskaitos patikrinimas, atstatymas, pirminių likučių koregavimas, ankstesnių deklaracijų tikslinimas ar kitos į pradinę apimtį neįtrauktos paslaugos nėra šios Sutarties dalykas ir teikiamos tik atskiru rašytiniu Šalių susitarimu už papildomą mokestį.',
        'Šia Sutartimi Paslaugų teikėjas neįsipareigoja atlikti finansinių ataskaitų audito, teisinio atstovavimo teismuose ar ikiteisminėse institucijose, fizinės turto ar atsargų inventorizacijos, pirminių dokumentų (sąskaitų faktūrų, sutarčių, įsakymų) rengimo Kliento vardu ar mokėjimo pavedimų tvirtinimo banke, nebent Šalys dėl konkrečių papildomų darbų susitaria raštu.',
      ],
    },
    {
      id: 'provider_rights_and_obligations',
      title: 'PASLAUGŲ TEIKĖJO TEISĖS IR PAREIGOS',
      items: [
        'Paslaugų teikėjas įsipareigoja teikti Paslaugas profesionaliai, sąžiningai ir rūpestingai, laikantis Lietuvos Respublikos teisės aktų reikalavimų bei nustatytų mokesčių deklaracijų ir finansinių ataskaitų pateikimo terminų, su sąlyga, kad Klientas laiku ir tinkamai įvykdė savo pareigas pagal šią Sutartį.',
        'Paslaugų teikėjas įsipareigoja registruoti Kliento pateiktus pirminius apskaitos dokumentus apskaitos registruose, apskaičiuoti darbo užmokestį ir su juo susijusius mokesčius (jei Klientas turi darbuotojų), parengti ir pateikti privalomas mėnesines, ketvirtines bei metines deklaracijas Valstybinei mokesčių inspekcijai (VMI), „Sodrai“, Valstybės duomenų agentūrai bei finansines ataskaitas VĮ Registrų centrui (jei taikoma Kliento teisinei formai).',
        'Paslaugų teikėjas įsipareigoja ne vėliau kaip likus 2 (dviem) darbo dienoms iki teisės aktuose nustatyto mokesčių sumokėjimo termino elektroniniu paštu informuoti Klientą apie apskaičiuotas mokėtinų mokesčių sumas, įmokų kodus ir mokėjimo terminus.',
        'Paslaugų teikėjas įsipareigoja nedelsdamas informuoti Klientą apie pastebėtus pateiktų apskaitos dokumentų trūkumus, neatitikimus teisės aktams ar trūkstamus dokumentus. Paslaugų teikėjas turi teisę pasikliauti Kliento pateiktų pirminių dokumentų tikrumu, teisėtumu ir išsamumu ir neprivalo tikrinti ūkinių operacijų faktinio atlikimo ar sandorių šalių patikimumo.',
        'Paslaugų teikėjas turi teisę gauti iš Kliento visus Paslaugoms suteikti būtinus paaiškinimus, patvirtinimus ir dokumentus, taip pat šioje Sutartyje nustatyta tvarka sustabdyti Paslaugų teikimą, jei Klientas laiku neapmoka sąskaitų arba nesuteikia privalomų įgaliojimų.',
      ],
    },
    {
      id: 'client_rights_and_obligations',
      title: 'KLIENTO TEISĖS IR PAREIGOS',
      items: [
        'Klientas įsipareigoja per 3 (tris) darbo dienas nuo Sutarties įsigaliojimo (bet ne vėliau kaip iki paslaugų teikimo pradžios datos) suteikti Paslaugų teikėjui visus Paslaugoms vykdyti būtinus atstovavimo įgaliojimus valstybinėse elektroninėse sistemose (VMI EDS, „Mano VMI“, i.MAS, „Sodros“ EDAS, VĮ Registrų centro savitarnoje, Valstybės duomenų agentūros e. statistikoje) bei, jei reikalinga, peržiūros (ne mokėjimo tvirtinimo) prieigas prie Kliento banko sąskaitų išrašų.',
        'Klientas įsipareigoja užtikrinti, kad visi Paslaugų teikėjui pateikiami pirminiai apskaitos dokumentai atitiktų Lietuvos Respublikos finansinės apskaitos įstatymo reikalavimus, būtų tikri, išsamūs ir pagrįsti realiai įvykusiomis ūkinėmis operacijomis. Vadovaujantis Lietuvos Respublikos finansinės apskaitos įstatymu, už ūkinių operacijų teisėtumą, pirminių dokumentų surašymą laiku, jų turinio teisingumą ir išsaugojimą atsako Kliento vadovas (arba individualią veiklą vykdantis fizinis asmuo).',
        'Klientas įsipareigoja laiku ir visiškai sumokėti visus valstybei bei darbuotojams priklausančius mokesčius ir įmokas pagal Paslaugų teikėjo pateiktus duomenis, taip pat laiku apmokėti Paslaugų teikėjo išrašytas sąskaitas faktūras.',
        'Klientas įsipareigoja nedelsdamas (ne vėliau kaip per 2 darbo dienas) raštu informuoti Paslaugų teikėją apie bet kokius esminius veiklos ar teisinio statuso pasikeitimus: vadovo, akcininkų ar narių pasikeitimą, PVM mokėtojo registravimą ar išregistravimą, naujų banko sąskaitų atidarymą, gautus VMI, „Sodros“ ar kitų priežiūros institucijų pranešimus, patikrinimus ar reikalavimus.',
        'Klientas turi teisę gauti informaciją apie finansinės apskaitos būklę, pateiktų deklaracijų patvirtinimus ir paaiškinimus dėl apskaičiuotų mokesčių.',
      ],
    },
    {
      id: 'documents_delivery',
      title: 'DOKUMENTŲ IR PERSONALO DUOMENŲ PATEIKIMO TVARKA',
      items: [
        'Klientas visus ataskaitinio mėnesio pirminius apskaitos dokumentus (pirkimo ir pardavimo sąskaitas faktūras, kasos dokumentus, banko sąskaitų išrašus ISO 20022 XML arba kitu suderintu formatu, avanso apyskaitas, kuro, komandiruočių, atsargų ir kitus dokumentus) pateikia Paslaugų teikėjui ne vėliau kaip iki kito mėnesio 5 (penktos) darbo dienos.',
        'Personalo ir darbo užmokesčio duomenis Klientas pateikia laikydamasis teisės aktų terminų: apie naujo darbuotojo priėmimą – ne vėliau kaip prieš 1 (vieną) darbo dieną iki darbo pradžios; apie darbuotojo atleidimą, atostogas, nemokamas atostogas, nedarbingumą ar darbo sąlygų pasikeitimą – tą pačią arba ne vėliau kaip kitą darbo dieną nuo įvykio; darbo laiko apskaitos žiniaraščius – iki kito mėnesio 2 (antros) darbo dienos.',
        'Dokumentai pateikiami elektroniniu būdu per Paslaugų teikėjo nurodytą apskaitos sistemą, klientų savitarną arba Šalių suderintą saugų elektroninio pašto kanalą. Pirminiai apskaitos dokumentai per platformą „Storno“ nesiunčiami ir joje nesaugomi.',
        'Klientui pavėlavus pateikti dokumentus ar pateikus juos neišsamius, Paslaugų teikėjas neatsako už atitinkamai pavėluotą deklaracijų pateikimą ar netikslumus; ankstesnių deklaracijų tikslinimas dėl Kliento pavėluotai pateiktų dokumentų laikomas papildoma paslauga ir apmokamas pagal Sutartyje nurodytą valandinį arba vienkartinį įkainį.',
      ],
    },
    {
      id: 'price_and_payment',
      title: 'PASLAUGŲ KAINA, KAINOS PERSKAIČIAVIMAS IR ATSISKAITYMO TVARKA',
      items: [
        'Pradinė mėnesinė Paslaugų kaina pagal Sutarties 1.2 punkte nurodytas apimtis sudaro {{monthly_price_eur}} Eur per mėnesį (be PVM). Jei Paslaugų teikėjas yra PVM mokėtojas, prie visų šioje Sutartyje nurodytų kainų papildomai pridedamas teisės aktuose nustatyto dydžio pridėtinės vertės mokestis (PVM); jei Paslaugų teikėjas nėra PVM mokėtojas – PVM neskaičiuojamas. {{annual_price_text}}',
        'Mėnesinė Paslaugų kaina kiekvieną mėnesį gali būti tikslinama automatiškai, jei faktiškai pasikeičia apskaitomų dokumentų (pirkimo, pardavimo sąskaitų, banko išrašo operacijų, banko pavedimų), darbuotojų ar kitų kintamųjų skaičius, pasikeičia Kliento PVM mokėtojo statusas arba atsiranda papildomų apskaitos poreikių (pvz., prekių apskaita, užsienio sandoriai, OSS/IOSS, Intrastat). Kainos perskaičiavimas atliekamas pagal Paslaugų teikėjo platformoje storno.lt paskelbtus ir Sutarties sudarymo dieną galiojusius kintamųjų įkainius.',
        'Apie planuojamą bazinių įkainių keitimą, nesusijusį su faktiškai padidėjusia dokumentų ar paslaugų apimtimi, Paslaugų teikėjas praneša Klientui raštu (el. paštu) ne vėliau kaip prieš 30 (trisdešimt) kalendorinių dienų. Nesutikdamas su pakeistais baziniais įkainiais, Klientas turi teisę nutraukti Sutartį iki naujų įkainių įsigaliojimo dienos, raštu apie tai pranešęs Paslaugų teikėjui.',
        'Sąskaitas faktūras už suteiktas Paslaugas Paslaugų teikėjas išrašo kartą per mėnesį (ne vėliau kaip iki kito mėnesio 10 dienos) ir siunčia Kliento rekvizituose nurodytu el. pašto adresu. Klientas apmoka sąskaitą bankiniu pavedimu per 10 (dešimt) kalendorinių dienų nuo jos išrašymo dienos. Už kiekvieną pavėluotą atsiskaitymo dieną Paslaugų teikėjas turi teisę reikalauti 0,02 % dydžio delspinigių nuo laiku nesumokėtos sumos.',
        'Klientui vėluojant apmokėti sąskaitą daugiau kaip 15 (penkiolika) kalendorinių dienų, Paslaugų teikėjas, iš anksto raštu (el. paštu) įspėjęs Klientą ne vėliau kaip prieš 5 (penkias) kalendorines dienas, turi teisę sustabdyti Paslaugų teikimą (įskaitant deklaracijų rengimą ir teikimą) iki visiško skolos padengimo. Sustabdžius Paslaugų teikimą šiame punkte nustatytu pagrindu, Paslaugų teikėjas neatsako už tuo laikotarpiu kilusias baudas, delspinigius ar kitus Kliento nuostolius.',
      ],
    },
    {
      id: 'liability',
      title: 'ŠALIŲ ATSAKOMYBĖ IR ŽALOS ATLYGINIMAS',
      items: [
        'Už Sutartyje numatytų prievolių nevykdymą arba netinkamą vykdymą Šalys atsako Lietuvos Respublikos civilinio kodekso ir šios Sutarties nustatyta tvarka.',
        'Paslaugų teikėjas atlygina Klientui tiesioginius dokumentais pagrįstus nuostolius (mokesčių administratoriaus ar „Sodros“ paskirtas baudas ir delspinigius), atsiradusius išimtinai dėl Paslaugų teikėjo kaltės (apskaitos klaidos ar praleisto deklaracijos pateikimo termino), jei Klientas laiku ir tiksliai pateikė visus reikalingus dokumentus, įgaliojimus bei informaciją.',
        'Paslaugų teikėjas neatsako už nuostolius, baudas ar delspinigius, jei jie kilo dėl: (a) Kliento pavėluotai pateiktų, neišsamių, netikslių ar fiktyvių dokumentų; (b) laiku nesuteiktų ar panaikintų valstybinių sistemų įgaliojimų; (c) Kliento vėlavimo sumokėti mokesčius į biudžetą; (d) Kliento veiksmų ar sandorių, atliktų nesilaikant Paslaugų teikėjo pateiktų rašytinių įspėjimų ar rekomendacijų; (e) laikotarpių iki Sutarties 1.2 punkte nurodytos pradžios datos.',
        'Išskyrus tyčios ar didelio neatsargumo atvejus (LR CK 6.252 str.), Paslaugų teikėjo bendra civilinė atsakomybė pagal šią Sutartį apsiriboja tik tiesioginiais Kliento nuostoliais (netiesioginiai nuostoliai ir negautos pajamos neatlyginami) ir negali viršyti bendros per paskutinius 12 (dvylika) mėnesių Kliento faktiškai sumokėtos Paslaugų kainos sumos (o jei Sutartis galiojo trumpiau – per visą jos galiojimo laikotarpį sumokėtos sumos).',
      ],
    },
    {
      id: 'confidentiality',
      title: 'KONFIDENCIALUMAS',
      items: [
        'Visa finansinė, komercinė, techninė, personalo ir kita informacija, kurią Šalys sužino vykdydamos šią Sutartį, laikoma konfidencialia informacija. Šalys įsipareigoja saugoti konfidencialią informaciją ir neatskleisti jos tretiesiems asmenims be išankstinio rašytinio kitos Šalies sutikimo.',
        'Konfidencialumo įsipareigojimas netaikomas informacijos teikimui valstybės ir priežiūros institucijoms (VMI, „Sodrai“, VĮ Registrų centrui, teismams, teisėsaugos institucijoms), kai tokia pareiga kyla iš Lietuvos Respublikos teisės aktų, taip pat Šalių darbuotojams, auditoriams, teisininkams ir IT sistemų tiekėjams, kuriems taikomi ne mažesni konfidencialumo įsipareigojimai.',
        'Šio skyriaus nuostatos galioja visą Sutarties galiojimo laikotarpį ir 5 (penkerius) metus po jos pasibaigimo ar nutraukimo.',
      ],
    },
    {
      id: 'data_processing_gdpr',
      title: 'ASMENS DUOMENŲ TVARKYMO SĄLYGOS (BDAR 28 STR.)',
      items: [
        'Vykdant šią Sutartį tvarkomų asmens duomenų (Kliento darbuotojų, vadovų, akcininkų, narių, individualių klientų ir tiekėjų identifikacinių, kontaktinių, darbo užmokesčio bei mokesčių duomenų) atžvilgiu Klientas veikia kaip duomenų valdytojas, o Paslaugų teikėjas – kaip duomenų tvarkytojas pagal 2016 m. balandžio 27 d. Europos Parlamento ir Tarybos reglamento (ES) 2016/679 (BDAR) 28 straipsnį.',
        'Paslaugų teikėjas įsipareigoja tvarkyti asmens duomenis tik Sutarties vykdymo ir teisinių prievolių apimtimi pagal dokumentuotus Kliento nurodymus, užtikrinti duomenis tvarkančių asmenų konfidencialumą, taikyti tinkamas technines ir organizacines saugumo priemones pagal BDAR 32 straipsnį ir ne vėliau kaip per 48 (keturiasdešimt aštuonias) valandas pranešti Klientui apie sužinotą asmens duomenų saugumo pažeidimą.',
        'Klientas suteikia Paslaugų teikėjui bendrą leidimą pasitelkti pagalbinius duomenų tvarkytojus (apskaitos programinės įrangos, debesijos ir IT infrastruktūros tiekėjus), su sąlyga, kad Paslaugų teikėjas sutartimi jiems nustato analogiškas duomenų apsaugos pareigas ir išlieka atsakingas Klientui už jų veiksmus.',
        'Pasibaigus Sutarčiai, Paslaugų teikėjas pagal Kliento pasirinkimą grąžina arba saugiai ištrina tvarkytus asmens duomenis, išskyrus atvejus, kai Lietuvos Respublikos teisės aktai (pvz., apskaitos ar mokesčių dokumentų archyvavimo taisyklės) reikalauja juos saugoti nustatytą terminą.',
      ],
    },
    {
      id: 'force_majeure',
      title: 'NENUGALIMA JĖGA (FORCE MAJEURE)',
      items: [
        'Šalis atleidžiama nuo atsakomybės už Sutarties nevykdymą ar netinkamą vykdymą, jei įrodo, kad prievolė neįvykdyta dėl nenugalimos jėgos (force majeure) aplinkybių, kaip jos apibrėžtos Lietuvos Respublikos civilinio kodekso 6.212 straipsnyje ir 1996 m. liepos 15 d. Lietuvos Respublikos Vyriausybės nutarime Nr. 840.',
        'Šalis, negalinti vykdyti įsipareigojimų dėl nenugalimos jėgos aplinkybių, privalo apie tai raštu pranešti kitai Šaliai ne vėliau kaip per 5 (penkias) darbo dienas nuo tokių aplinkybių atsiradimo. Prievolių vykdymo terminas pratęsiamas nenugalimos jėgos aplinkybių veikimo laikotarpiui.',
      ],
    },
    {
      id: 'term_termination_handover',
      title: 'SUTARTIES GALIOJIMAS, NUTRAUKIMAS IR APSKAITOS PERDAVIMAS',
      items: [
        'Sutartis įsigalioja nuo momento, kai ją kvalifikuotais elektroniniais parašais, atitinkančiais Reglamento (ES) Nr. 910/2014 (eIDAS) reikalavimus, pasirašo abi Šalys, ir galioja neterminuotai.',
        'Kiekviena Šalis turi teisę vienašališkai nutraukti šią Sutartį be kitos Šalies kaltės, raštu (el. paštu) įspėjusi kitą Šalį ne vėliau kaip prieš 30 (trisdešimt) kalendorinių dienų. Dėl esminio Sutarties pažeidimo (įskaitant Kliento atsiskaitymo vėlavimą daugiau kaip 30 kalendorinių dienų arba sistemingą dokumentų neteikimą) nukentėjusioji Šalis turi teisę nutraukti Sutartį įspėjusi prieš 5 (penkias) darbo dienas.',
        'Nutraukus Sutartį, Šalys privalo visiškai atsiskaityti už faktiškai suteiktas Paslaugas iki Sutarties pasibaigimo dienos. Paslaugų teikėjas parengia ir pateikia deklaracijas už visus pasibaigusius ataskaitinius mėnesius, už kuriuos buvo pateikti dokumentai ir atliktas atsiskaitymas.',
        'Per 10 (dešimt) darbo dienų nuo Sutarties pasibaigimo dienos ir visiško Kliento atsiskaitymo už faktiškai suteiktas Paslaugas, Paslaugų teikėjas elektroniniu būdu (standartiniais PDF / Excel / CSV formatais) perduoda Klientui sukauptus apskaitos registrus (didžiąją knygą, bandomąjį balansą, pirkėjų ir tiekėjų skolų likučius, ilgalaikio turto korteles, darbo užmokesčio ir nepanaudotų atostogų likučius, pateiktų deklaracijų kopijas) bei turimus pirminius dokumentus. Perdavimas įforminamas Šalių pasirašomu perdavimo–priėmimo aktu.',
      ],
    },
    {
      id: 'platform_status',
      title: 'PLATFORMOS „STORNO“ TEISINIS STATUSAS',
      items: [
        'Šalys patvirtina ir supranta, kad internetinė platforma „Storno“ (storno.lt), kurią valdo {{operator_full}} (el. paštas {{operator_email}}, tel. {{operator_phone}}), yra išimtinai informacinė ir techninė tarpininkavimo priemonė, padedanti palyginti paslaugų kainas ir inicijuoti elektroninį pasirašymą, ir NĖRA šios Sutarties šalis. Klientui platformos „Storno“ naudojimas yra nemokamas.',
        'Visos iš šios Sutarties kylančios teisės, pareigos, atsakomybė už apskaitos paslaugų kokybę, deklaracijų teisingumą, kainos perskaičiavimą bei tarpusavio atsiskaitymus atsiranda ir vykdomos išimtinai tarp Kliento ir Paslaugų teikėjo. Platformos „Storno“ valdytojas netvarko Kliento apskaitos ir neatsako už Šalių prievolių vykdymą.',
      ],
    },
    {
      id: 'final_provisions',
      title: 'BAIGIAMOSIOS NUOSTATOS, PRANEŠIMAI IR GINČŲ SPRENDIMAS',
      items: [
        'Šiai Sutarčiai ir iš jos kylantiems santykiams taikoma Lietuvos Respublikos teisė. Visi ginčai sprendžiami Šalių derybomis; nepavykus susitarti per 30 (trisdešimt) kalendorinių dienų nuo rašytinės pretenzijos gavimo dienos, ginčas sprendžiamas Lietuvos Respublikos teismuose pagal Lietuvos Respublikos civilinio proceso kodekso nustatytas teismingumo taisykles.',
        'Visi pagal šią Sutartį siunčiami oficialūs pranešimai, sąskaitos ir įspėjimai laikomi tinkamai įteiktais, kai išsiunčiami Šalių rekvizituose nurodytais elektroninio pašto adresais, ir laikomi gautais kitą darbo dieną po jų išsiuntimo. Apie rekvizitų ar el. pašto pasikeitimą Šalis privalo raštu pranešti kitai Šaliai ne vėliau kaip per 3 (tris) darbo dienas.',
        'Jei kuri nors šios Sutarties nuostata pripažįstama negaliojančia, tai nedaro įtakos likusių Sutarties nuostatų galiojimui. Bet kokie šios Sutarties pakeitimai ar papildymai galioja tik tuo atveju, jei yra sudaryti raštu (įskaitant elektroninę formą, pasirašytą kvalifikuotais el. parašais arba Šalių patvirtintą el. paštu dėl apimties korekcijų).',
        'Ši Sutartis sudaryta elektronine forma, pasirašoma abiejų Šalių kvalifikuotais elektroniniais parašais ir turi tokią pačią teisinę galią kaip popierinis dokumentas su ranka pasirašytais parašais.',
      ],
    },
  ],
};

export const CLIENT_FIELDS = [
  'name', 'code', 'vat', 'address', 'representative', 'position', 'basis', 'email', 'phone', 'bank',
];

export const LIMITS = {
  name: 200, code: 20, vat: 16, address: 250, representative: 120, position: 80, basis: 120, email: 120, phone: 30, bank: 40,
};

// Kliento duomenų patikra serveryje (tinka ir įmonėms su 9 sk. kodu, ir IV pažymos Nr.).
export function validateClient(input) {
  const errors = {};
  const c = {};
  for (const f of CLIENT_FIELDS) {
    const v = String((input && input[f]) ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
    if (v.length > LIMITS[f]) errors[f] = 'Per ilga reikšmė';
    c[f] = v;
  }
  for (const f of ['name', 'code', 'address', 'representative', 'position', 'email']) {
    if (!c[f]) errors[f] = 'Privalomas laukas';
  }
  if (c.code && !/^\d{6,11}$/.test(c.code)) errors.code = 'Įmonės kodas (9 sk.) arba IV pažymos numeris';
  if (c.vat && !/^(LT)?(\d{9}|\d{12})$/i.test(c.vat.replace(/\s/g, ''))) errors.vat = 'Neteisingas PVM kodas';
  if (c.email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(c.email)) errors.email = 'Neteisingas el. paštas';
  if (!c.basis) c.basis = 'įstatus';
  return { ok: Object.keys(errors).length === 0, errors, client: c };
}

function ltDate(d) {
  const months = ['sausio', 'vasario', 'kovo', 'balandžio', 'gegužės', 'birželio', 'liepos', 'rugpjūčio', 'rugsėjo', 'spalio', 'lapkričio', 'gruodžio'];
  return `${d.getFullYear()} m. ${months[d.getMonth()]} ${d.getDate()} d.`;
}

function partyLine(p) {
  const vat = p.vat ? `, PVM mokėtojo kodas ${p.vat}` : '';
  const isIv = p.legalForm && String(p.legalForm).toLowerCase().includes('individuali');
  if (isIv && (!p.representative || p.representative.trim().toLowerCase() === String(p.name || '').trim().toLowerCase())) {
    return `${p.name}, vykdantis (-i) individualią veiklą pagal pažymą Nr. ${p.code || 'nenurodytas'}${vat}, veiklos adresas ${p.address || 'nenurodytas'}`;
  }
  const codeLabel = isIv
    ? `individualios veiklos pažymos Nr. ${p.code || 'nenurodytas'}`
    : `juridinio asmens kodas ${p.code || 'nenurodytas'}`;
  const rawBasis = String(p.basis || 'bendrovės įstatus').trim();
  const basisText = rawBasis.toLowerCase() === 'įstatus' ? 'bendrovės įstatus' : rawBasis;
  return `${p.name}, ${codeLabel}${vat}, buveinės / veiklos adresas ${p.address || 'nenurodytas'}, atstovaujama (-as) ${p.position || 'vadovo'}, ${p.representative || p.name}, veikiančio (-ios) pagal ${basisText}`;
}

function fillPlaceholders(text, vars) {
  return String(text).replace(/\{\{([a-z0-9_]+)\}\}/gi, (_, key) => (vars[key] !== undefined ? String(vars[key]) : `{{${key}}}`));
}

function buildScopeSummary(summary = {}) {
  const parts = [];
  if (summary.legalForm) parts.push(`veiklos forma – ${summary.legalForm}`);
  if (summary.vat) parts.push(`PVM statusas – ${summary.vat}`);
  if (summary.industry) parts.push(`veiklos sritis – ${summary.industry}`);
  if (summary.situation) parts.push(`situacija – ${summary.situation}`);
  if (summary.employees !== undefined && summary.employees !== '') parts.push(`darbuotojų skaičius – ${summary.employees}`);
  const hasSplitInvoices = (summary.purchases !== undefined && summary.purchases !== '') || (summary.sales !== undefined && summary.sales !== '');
  if (hasSplitInvoices) {
    if (summary.purchases !== undefined && summary.purchases !== '') parts.push(`pirkimo sąskaitos / mėn. – ${summary.purchases}`);
    if (summary.sales !== undefined && summary.sales !== '') parts.push(`pardavimo sąskaitos / mėn. – ${summary.sales}`);
  } else if (summary.invoices !== undefined && summary.invoices !== '') {
    parts.push(`sąskaitų per mėn. – ${summary.invoices}`);
  }
  if (summary.bank !== undefined && summary.bank !== '') parts.push(`banko išrašo operacijos / mėn. – ${summary.bank}`);
  if (summary.bankPayments !== undefined && summary.bankPayments !== '' && Number(summary.bankPayments) > 0) {
    parts.push(`banko pavedimų suvedimas / mėn. – ${summary.bankPayments}`);
  }
  if (summary.extraScope) parts.push(`papildomos paslaugos – ${summary.extraScope}`);
  return parts.length ? parts.join('; ') : 'pagal Kliento platformoje storno.lt pateiktas apimtis';
}

function buildAnnualAndExtraPriceText(annualEur, summary, partner) {
  const hourlyRate = Number((summary && summary.hourlyRate) || (partner && partner.pricing && partner.pricing.rates && partner.pricing.rates.hourly) || 0);
  const oo = (summary && summary.oneOff) || (partner && partner.pricing && partner.pricing.oneOff) || {};
  const ooParts = [];
  const addOneOff = (val, label) => {
    if (val === null || val === undefined || val === '') return;
    const n = Number(val);
    if (!Number.isFinite(n) || n < 0) return;
    ooParts.push(n === 0 ? `${label} – įskaičiuota` : `${label} – ${n.toFixed(2).replace('.', ',')} Eur`);
  };
  addOneOff(oo.hireFire, 'darbuotojo priėmimas / atleidimas');
  addOneOff(oo.interimReport, 'tarpinis balansas');
  addOneOff(oo.extraDeclaration, 'papildoma deklaracija');
  addOneOff(oo.docPrep, 'sutarties / įsakymo paruošimas');

  return (annualEur > 0
    ? `Metinių finansinių ataskaitų ir metinių deklaracijų parengimo mokestis – ${Number(annualEur).toFixed(2).replace('.', ',')} Eur (be PVM).`
    : 'Metinių finansinių ataskaitų ir deklaracijų parengimas įskaičiuotas į mėnesio mokestį arba derinamas pagal Paslaugų teikėjo skaičiuoklėje nurodytas sąlygas.') +
    (hourlyRate > 0 ? ` Papildomų darbų ir konsultacijų valandinis įkainis – ${hourlyRate.toFixed(2).replace('.', ',')} Eur/val. (be PVM).` : '') +
    (ooParts.length ? ` Vienkartinių paslaugų įkainiai (be PVM): ${ooParts.join('; ')}.` : '');
}

function appendSignatureBlock(doc, partner, client, sectionNumber = '') {
  doc.ensure(240);
  const heading = sectionNumber ? `${sectionNumber}. ŠALIŲ REKVIZITAI IR PARAŠAI` : 'ŠALIŲ REKVIZITAI IR PARAŠAI';
  doc.paragraph(heading, { bold: true, size: 10.5, align: 'center', spaceBefore: 14, spaceAfter: 8 });
  const req = (p) => [
    p.name,
    p.code ? `Kodas / IV pažymos Nr.: ${p.code}` : '',
    p.vat ? `PVM mokėtojo kodas: ${p.vat}` : 'Ne PVM mokėtojas',
    p.address ? `Adresas: ${p.address}` : '',
    p.email ? `El. paštas: ${p.email}` : '',
    p.phone ? `Telefonas: ${p.phone}` : '',
  ].filter(Boolean);
  const L = req(partner);
  const R = req(client);
  const rows = [{ cells: ['Paslaugų teikėjas', 'Klientas'], bold: true }];
  for (let i = 0; i < Math.max(L.length, R.length); i++) rows.push({ cells: [L[i] || '', R[i] || ''] });
  rows.push({ cells: [cap(partner.position || 'Atstovas'), cap(client.position || 'Atstovas')], spaceBefore: 18 });
  rows.push({ cells: [partner.representative || partner.name, client.representative || client.name] });
  rows.push({ cells: ['Pasirašyta kvalifikuotu el. parašu (eIDAS)', 'Pasirašyta kvalifikuotu el. parašu (eIDAS)'], spaceBefore: 6 });
  doc.columns(rows);
}

// Tikras puslapis-po-puslapio dviejų PDF dokumentų sujungimas (pdf-lib).
export async function mergePdfBytes(firstPdfBytes, secondPdfBytes) {
  const merged = await PDFDocument.load(firstPdfBytes);
  const second = await PDFDocument.load(secondPdfBytes);
  const copiedPages = await merged.copyPages(second, second.getPageIndices());
  for (const page of copiedPages) merged.addPage(page);
  return new Uint8Array(await merged.save());
}

// 1 variantas: Storno standartinė sutartis (automatiškai įrašomi buhalterio, kliento ir kainos duomenys).
export async function renderStandardContract({
  number,
  date = new Date(),
  client,
  partner = DEMO_PARTNER,
  priceEur = 90,
  annualEur = 0,
  summary = {},
  demo = false,
}) {
  const doc = new PdfDoc({ title: `Buhalterinės apskaitos paslaugų sutartis Nr. ${number}`, footer: `Buhalterinės apskaitos paslaugų sutartis Nr. ${number}` });
  const vars = {
    contract_number: number,
    contract_date: ltDate(date),
    partner_party_line: partyLine(partner),
    client_party_line: partyLine(client),
    partner_name: partner.name,
    client_name: client.name,
    scope_summary: buildScopeSummary(summary),
    monthly_price_eur: Number(priceEur).toFixed(2).replace('.', ','),
    annual_price_text: buildAnnualAndExtraPriceText(annualEur, summary, partner),
    start_date: summary.startDate || 'suderinama atskiru rašytiniu Šalių susitarimu',
    operator_full: `${STORNO_OPERATOR.name} (${STORNO_OPERATOR.legalForm})`,
    operator_email: STORNO_OPERATOR.email,
    operator_phone: STORNO_OPERATOR.phone,
  };

  if (demo) doc.paragraph('DEMONSTRACINĖ VERSIJA – TEISINĖS GALIOS NETURI', { bold: true, size: 9, align: 'center', spaceAfter: 10 });
  doc.paragraph(STANDARD_CONTRACT_TEMPLATE.title, { bold: true, size: 13.5, align: 'center', spaceAfter: 2 });
  doc.paragraph(`Nr. ${number}`, { bold: true, size: 11, align: 'center', spaceAfter: 2 });
  doc.paragraph(ltDate(date), { size: 10.5, align: 'center', spaceAfter: 14 });
  doc.paragraph(fillPlaceholders(STANDARD_CONTRACT_TEMPLATE.preamble, vars), { size: 10.5, spaceAfter: 10 });

  STANDARD_CONTRACT_TEMPLATE.sections.forEach((sec, i) => {
    doc.ensure(46);
    doc.paragraph(`${i + 1}. ${sec.title}`, { bold: true, size: 10.5, spaceBefore: 6, spaceAfter: 4 });
    sec.items.forEach((item, j) => {
      doc.paragraph(fillPlaceholders(item, vars), { size: 10.5, indent: 34, label: `${i + 1}.${j + 1}.`, spaceAfter: 5 });
    });
  });

  appendSignatureBlock(doc, partner, client, String(STANDARD_CONTRACT_TEMPLATE.sections.length + 1));
  return doc.save();
}

// 2 variantas: Oficiali užsakymo specifikacija (Priedas Nr. 1) + tiesiogiai prijungti buhalterio sutarties PDF puslapiai.
export async function renderCustomOrderAppendix({
  number,
  date = new Date(),
  client,
  partner = DEMO_PARTNER,
  priceEur = 90,
  annualEur = 0,
  summary = {},
  templateName = 'buhalterio-salygos.pdf',
  templateSha256 = '',
  templatePdfBytes = null,
  demo = false,
}) {
  // Patikriname, ar buhalterio PDF tinkamas tikram puslapių sujungimui per pdf-lib.
  let canMergePages = false;
  let customPageCount = 0;
  if (templatePdfBytes && templatePdfBytes.length) {
    try {
      const parsed = await PDFDocument.load(templatePdfBytes);
      customPageCount = parsed.getPageCount();
      canMergePages = customPageCount > 0;
    } catch {
      canMergePages = false;
    }
  }

  const doc = new PdfDoc({
    title: `Užsakymo specifikacija (Priedas Nr. 1) Nr. ${number}`,
    footer: `Užsakymo specifikacija (Priedas Nr. 1) Nr. ${number}`,
  });

  if (demo) doc.paragraph('DEMONSTRACINĖ VERSIJA – TEISINĖS GALIOS NETURI', { bold: true, size: 9, align: 'center', spaceAfter: 10 });
  doc.paragraph('BUHALTERINĖS APSKAITOS PASLAUGŲ UŽSAKYMO SPECIFIKACIJA', { bold: true, size: 13, align: 'center', spaceAfter: 2 });
  doc.paragraph(`Priedas Nr. 1 prie Paslaugų teikėjo sutarties („${templateName}“)` , { size: 10, align: 'center', spaceAfter: 2 });
  doc.paragraph(`Užsakymo Nr. ${number} · ${ltDate(date)}`, { size: 10.5, align: 'center', spaceAfter: 14 });

  doc.paragraph(
    `Ši užsakymo specifikacija (toliau – Priedas Nr. 1) yra neatskiriama buhalterinės apskaitos paslaugų sutarties (toliau – Pagrindinė sutartis), sudaromos tarp ${partyLine(partner)} (toliau – Paslaugų teikėjas) ir ${partyLine(client)} (toliau – Klientas) pagal prie šio dokumento pridėtas Paslaugų teikėjo sutarties sąlygas „${templateName}“, dalis.`,
    { size: 10.5, spaceAfter: 10 }
  );

  const attachedNote = canMergePages
    ? `Originalus Paslaugų teikėjo Pagrindinės sutarties PDF dokumentas (${customPageCount} psl.) yra tiesiogiai prijungtas tolesniuose šio bendro elektroninio dokumento puslapiuose ir sudaro vieną vientisą elektroninį dokumentą, užantspauduojamą tais pačiais Šalių kvalifikuotais elektroniniais parašais pagal Reglamento (ES) Nr. 910/2014 (eIDAS) reikalavimus.`
    : templatePdfBytes && templatePdfBytes.length
      ? 'Originalus Paslaugų teikėjo Pagrindinės sutarties PDF dokumentas yra įterptas šiame pasirašomame PDF faile kaip neatskiriamas priedas (/EmbeddedFiles) ir užantspauduojamas tais pačiais kvalifikuotais elektroniniais parašais.'
      : 'Klientas prieš pasirašydamas susipažino su Paslaugų teikėjo Pagrindinės sutarties sąlygomis platformoje storno.lt.';

  const sections = [
    ['PRIEDO PASKIRTIS IR NUOSTATŲ PIRMENYBĖ', [
      'Šiuo Priedu Nr. 1 Šalys patvirtina individualius Kliento pasirinktos paslaugų apimties, paslaugų teikimo pradžios ir kainodaros parametrus, suderintus pasinaudojus skaičiuokle platformoje storno.lt.',
      'Esant prieštaravimams tarp šio Priedo Nr. 1 komercinių sąlygų (pradinės paslaugų apimties, kainos, valandinio ar vienkartinių įkainių, paslaugų pradžios datos) ir Pagrindinės sutarties bendrųjų nuostatų ar neužpildytų šablono vietų, pirmenybė teikiama šio Priedo Nr. 1 nuostatoms. Visoms kitoms Šalių teisėms, pareigoms, atsakomybei, konfidencialumui, asmens duomenų tvarkymui ir sutarties nutraukimo tvarkai taikomos Pagrindinės sutarties nuostatos.',
    ]],
    ['SUDERINTA PASLAUGŲ APIMTIS IR PRADŽIA', [
      `Pradinė mėnesinė paslaugų apimtis pagal Kliento pateiktus duomenis: ${buildScopeSummary(summary)}.`,
      `Suderinta paslaugų teikimo pradžios data: ${summary.startDate || 'derinama atskiru rašytiniu Šalių susitarimu'}. Jei Pagrindinėje sutartyje nenustatyta kitaip, ankstesnių ataskaitinių laikotarpių apskaitos patikrinimas ar atstatymas derinamas atskiru rašytiniu Šalių susitarimu.`,
    ]],
    ['KAINODARA IR KAINOS PERSKAIČIAVIMO PAGRINDAI', [
      `Pradinė mėnesinė paslaugų kaina pagal 2.1 punkte nurodytas apimtis – ${Number(priceEur).toFixed(2).replace('.', ',')} Eur per mėnesį (be PVM). Jei Paslaugų teikėjas yra PVM mokėtojas, prie nurodytų kainų papildomai pridedamas teisės aktuose nustatyto dydžio PVM; jei nėra PVM mokėtojas – PVM neskaičiuojamas.`,
      `Papildomi ir metiniai įkainiai: ${buildAnnualAndExtraPriceText(annualEur, summary, partner)}`,
      'Faktiškai pasikeitus apskaitomų dokumentų, darbuotojų ar kitų kintamųjų kiekiui arba PVM mokėtojo statusui, mėnesinė kaina perskaičiuojama pagal Paslaugų teikėjo platformoje storno.lt paskelbtus ir Sutarties sudarymo dieną galiojusius kintamųjų įkainius bei Pagrindinės sutarties sąlygas.',
    ]],
    ['PRIJUNGTAS PAGRINDINĖS SUTARTIES DOKUMENTAS (PDF)', [
      `Pagrindinės sutarties failo pavadinimas: „${templateName}“.` + (templateSha256 ? ` Kriptografinė kontrolinė suma (SHA-256): ${templateSha256}.` : ''),
      attachedNote,
    ]],
    ['PLATFORMOS „STORNO“ TEISINIS STATUSAS', [
      `Šalys patvirtina ir supranta, kad internetinė platforma „Storno“ (storno.lt), kurią valdo ${STORNO_OPERATOR.name} (${STORNO_OPERATOR.legalForm}, el. paštas ${STORNO_OPERATOR.email}, tel. ${STORNO_OPERATOR.phone}), yra išimtinai informacinė ir techninė tarpininkavimo priemonė ir NĖRA šios buhalterinės apskaitos paslaugų sutarties ar Priedo Nr. 1 šalis. Klientui platformos naudojimas yra nemokamas.`,
      'Visos iš Sutarties kylančios teisės, pareigos, atsakomybė už paslaugų kokybę ir tarpusavio atsiskaitymai kyla išimtinai tarp Kliento ir Paslaugų teikėjo.',
    ]],
  ];

  sections.forEach(([title, items], i) => {
    doc.ensure(46);
    doc.paragraph(`${i + 1}. ${title}`, { bold: true, size: 10.5, spaceBefore: 6, spaceAfter: 4 });
    items.forEach((t, j) => doc.paragraph(t, { size: 10.5, indent: 34, label: `${i + 1}.${j + 1}.`, spaceAfter: 5 }));
  });

  appendSignatureBlock(doc, partner, client, String(sections.length + 1));

  if (canMergePages) {
    const appendixBytes = await doc.save();
    try {
      return await mergePdfBytes(appendixBytes, templatePdfBytes);
    } catch {
      // Saugus atsarginis variantas, jei pdf-lib negalėtų perrašyti konkretaus PDF objekto.
    }
  }

  if (templatePdfBytes && templatePdfBytes.length) {
    doc.attachFile({
      filename: templateName,
      bytes: templatePdfBytes,
      description: 'Buhalterio (Paslaugų teikėjo) sutarties sąlygos (PDF)',
    });
  }
  return doc.save();
}

// Atgalinio suderinamumo pseudonimas esamiems testams / demo maršrutams.
export const renderDemoContract = renderStandardContract;

function cap(s) {
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
}
