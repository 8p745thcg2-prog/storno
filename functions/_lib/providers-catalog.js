// Storno pavyzdiniai buhalterių profiliai (neutralūs variantai be tikrų pavadinimų ar vardų).
export default [
  {
    "id": "storno-cat-1",
    "slug": "pavyzdys-uab-skaitmenine",
    "mark": "1",
    "name": "Buhalterinė įmonė Nr. 1 (UAB)",
    "legalForm": "UAB",
    "tag": "Skaitmeninė apskaita",
    "contractMode": "standard",
    "desc": "Nuotolinė apskaita paslaugų, IT ir konsultacijų verslui su aiškia kintamųjų kainodara.",
    "summary": "Visiškai skaitmenizuota buhalterinė apskaita MB, UAB ir individualiai veiklai. Dokumentai perduodami vienoje sistemoje, o visi įkainiai iš anksto matomi Storno skaičiuoklėje.",
    "features": [
      "Asmeninis buhalteris ir atsakymas per 3 d. d.",
      "Automatinis banko XML importas",
      "Aiški kintamųjų kainodara be paslėptų mokesčių"
    ],
    "highlights": [
      "Metinės deklaracijos įskaičiuotos nuolatiniams klientams"
    ],
    "software": [
      "Rivilė",
      "B1"
    ],
    "legalForms": [
      "Individuali veikla",
      "MB",
      "UAB",
      "IĮ"
    ],
    "workStyle": {
      "focus": "Paslaugų, IT, agentūrų ir nuotolinis verslas",
      "documents": "Skaitmeninis pateikimas per savitarną arba el. paštu",
      "communication": "Priskirtas asmeninis buhalteris darbo dienomis"
    },
    "pricing": {
      "model": "package",
      "base": 90,
      "minimum": 40,
      "baseByForm": {
        "iv_no_vat": 40,
        "iv_vat": 65,
        "mb_no_vat": 90,
        "mb_vat": 120,
        "uab_no_vat": 110,
        "uab_vat": 140,
        "ii_no_vat": 75,
        "ii_vat": 100,
        "vsi_no_vat": 80,
        "vsi_vat": 105
      },
      "included": {
        "invoices": 20,
        "bank": 20,
        "employees": 1
      },
      "rates": {
        "invoice": 1.2,
        "bankImport": 0.3,
        "bankPdf": 0.65,
        "employee": 18,
        "paidMember": 8,
        "svs": 10,
        "cash": 0.8,
        "register": 5,
        "asset": 1,
        "vehicle": 5,
        "trip": 6,
        "fx": 1.5,
        "euReport": 8,
        "oss": 25,
        "stock": 25,
        "stockSummary": 10,
        "access": 5,
        "hr": 10,
        "report": 20,
        "intrastat": 15,
        "bankPayment": 2,
        "bClass": 5
      },
      "annual": {
        "included": true,
        "base": 0,
        "member": 8,
        "employee": 4,
        "asset": 2,
        "vehicle": 15
      }
    },
    "rating": 5,
    "reviews": 0,
    "clients": 0
  },
  {
    "id": "storno-cat-2",
    "slug": "pavyzdys-iv-buhalteris",
    "mark": "2",
    "name": "Savarankiškas buhalteris Nr. 2 (IV)",
    "legalForm": "Individuali veikla",
    "tag": "IV ir naujoms MB",
    "contractMode": "standard",
    "desc": "Savarankiškas buhalteris individualiai veiklai ir jaunoms mažosioms bendrijoms.",
    "summary": "Tiesioginis darbas be tarpininkų su savarankišku buhalteriu. Specializacija – individuali veikla pagal pažymą, PVM registracija ir naujai steigiamos MB.",
    "features": [
      "Tiesioginis ryšys su buhalteriu",
      "Vienetinė kainodara be abonementinio paketo",
      "Pagalba pradedant veiklą ir registruojant PVM"
    ],
    "highlights": [
      "Lankstus apmokėjimas pagal realias mėnesio apimtis"
    ],
    "software": [
      "B1",
      "Site.pro"
    ],
    "legalForms": [
      "Individuali veikla",
      "MB",
      "IĮ"
    ],
    "workStyle": {
      "focus": "Laisvai samdomi specialistai, IV ir naujos MB",
      "documents": "Dokumentų perdavimas el. paštu arba per debesų aplanką",
      "communication": "Greiti atsakymai telefonu ir el. paštu darbo dienomis"
    },
    "pricing": {
      "model": "itemized",
      "base": 85,
      "minimum": 38,
      "baseByForm": {
        "iv_no_vat": 38,
        "iv_vat": 62,
        "mb_no_vat": 85,
        "mb_vat": 115,
        "uab_no_vat": 105,
        "uab_vat": 135,
        "ii_no_vat": 70,
        "ii_vat": 95,
        "vsi_no_vat": 75,
        "vsi_vat": 100
      },
      "included": {
        "invoices": 0,
        "bank": 0,
        "employees": 0
      },
      "rates": {
        "invoice": 1.15,
        "bankImport": 0.25,
        "bankPdf": 0.6,
        "employee": 17,
        "paidMember": 7,
        "svs": 10,
        "cash": 0.8,
        "register": 5,
        "asset": 1,
        "vehicle": 5,
        "trip": 6,
        "fx": 1.4,
        "euReport": 8,
        "oss": null,
        "stock": null,
        "stockSummary": 9,
        "access": 5,
        "hr": 9,
        "report": 18,
        "intrastat": null,
        "bankPayment": 2,
        "bClass": 4
      },
      "annual": {
        "included": false,
        "base": 90,
        "member": 8,
        "employee": 4,
        "asset": 2,
        "vehicle": 15
      }
    },
    "rating": 5,
    "reviews": 0,
    "clients": 0
  },
  {
    "id": "storno-cat-3",
    "slug": "pavyzdys-mb-prekyba",
    "mark": "3",
    "name": "Apskaitos bendrija Nr. 3 (MB)",
    "legalForm": "MB",
    "tag": "Prekybai ir e. prekybai",
    "contractMode": "custom_pdf",
    "templateName": "pavyzdine-sutartis.pdf",
    "desc": "Specializuota apskaita e. parduotuvėms, sandėlio ir tarptautinių sandorių verslui.",
    "summary": "Patyrusi apskaitos komanda, dirbanti su e. prekyba, mokėjimų surinkėjais, sandėlio apskaita, ES pardavimais ir OSS / IOSS deklaracijomis.",
    "features": [
      "E. prekybos, sandėlio ir OSS/IOSS patirtis",
      "Į bazę įskaičiuota 35 sąskaitos per mėn.",
      "Mokėjimų surinkėjų ir valiutų suderinimas"
    ],
    "highlights": [
      "E. prekybos, sandėlio ir tarptautinių sandorių specializacija"
    ],
    "software": [
      "Rivilė",
      "ROBO",
      "B1"
    ],
    "legalForms": [
      "MB",
      "UAB",
      "Individuali veikla"
    ],
    "workStyle": {
      "focus": "E. parduotuvės, didmeninė ir mažmeninė prekyba",
      "documents": "Prekybos platformų ir sandėlio ataskaitų importas",
      "communication": "Reguliarus likučių sutikrinimas ir greitas ryšys"
    },
    "pricing": {
      "model": "package",
      "base": 95,
      "minimum": 45,
      "baseByForm": {
        "iv_no_vat": 45,
        "iv_vat": 70,
        "mb_no_vat": 95,
        "mb_vat": 125,
        "uab_no_vat": 115,
        "uab_vat": 145,
        "ii_no_vat": 80,
        "ii_vat": 105,
        "vsi_no_vat": 85,
        "vsi_vat": 110
      },
      "included": {
        "invoices": 35,
        "bank": 25,
        "employees": 1
      },
      "rates": {
        "invoice": 1.35,
        "bankImport": 0.3,
        "bankPdf": 0.65,
        "employee": 19,
        "paidMember": 8,
        "svs": 10,
        "cash": 0.8,
        "register": 5,
        "asset": 1,
        "vehicle": 5,
        "trip": 6,
        "fx": 1.5,
        "euReport": 8,
        "oss": 20,
        "stock": 20,
        "stockSummary": 10,
        "access": 5,
        "hr": 10,
        "report": 20,
        "intrastat": 18,
        "bankPayment": 1.5,
        "bClass": 5
      },
      "annual": {
        "included": false,
        "base": 120,
        "member": 8,
        "employee": 4,
        "asset": 2,
        "vehicle": 15
      }
    },
    "rating": 5,
    "reviews": 0,
    "clients": 0
  },
  {
    "id": "storno-cat-4",
    "slug": "pavyzdys-uab-mokesciai",
    "mark": "4",
    "name": "Apskaitos ir mokesčių įmonė Nr. 4 (UAB)",
    "legalForm": "UAB",
    "tag": "Apskaita ir mokesčiai",
    "contractMode": "standard",
    "desc": "Buhalterinė apskaita su mokesčių planavimu ir išankstiniais terminų priminimais.",
    "summary": "Apskaitos paslaugos kartu su nuolatinėmis mokesčių konsultacijomis augančioms UAB, MB ir paslaugų bendrovėms.",
    "features": [
      "Mėnesinė mokesčių konsultacija įskaičiuota",
      "Metinės deklaracijos be atskiro mokesčio",
      "Dirba su Rivilė, B1 ir Site.pro"
    ],
    "highlights": [
      "Išankstiniai priminimai apie mokestines prievoles"
    ],
    "software": [
      "Rivilė",
      "B1",
      "Site.pro"
    ],
    "legalForms": [
      "UAB",
      "MB",
      "IĮ",
      "Individuali veikla"
    ],
    "workStyle": {
      "focus": "Augančios paslaugų, B2B ir konsultacijų įmonės",
      "documents": "Lankstus dokumentų teikimas pagal jūsų programą",
      "communication": "Suplanuota mėnesinė konsultacija su buhalteriu"
    },
    "pricing": {
      "model": "package",
      "base": 92,
      "minimum": 42,
      "baseByForm": {
        "iv_no_vat": 42,
        "iv_vat": 68,
        "mb_no_vat": 92,
        "mb_vat": 122,
        "uab_no_vat": 112,
        "uab_vat": 142,
        "ii_no_vat": 78,
        "ii_vat": 102,
        "vsi_no_vat": 82,
        "vsi_vat": 108
      },
      "included": {
        "invoices": 20,
        "bank": 20,
        "employees": 1
      },
      "rates": {
        "invoice": 1.3,
        "bankImport": 0.3,
        "bankPdf": 0.65,
        "employee": 19,
        "paidMember": 8,
        "svs": 10,
        "cash": 0.8,
        "register": 5,
        "asset": 1,
        "vehicle": 5,
        "trip": 6,
        "fx": 1.5,
        "euReport": 8,
        "oss": 25,
        "stock": 25,
        "stockSummary": 10,
        "access": 5,
        "hr": 10,
        "report": 18,
        "intrastat": 15,
        "bankPayment": 2,
        "bClass": 5
      },
      "annual": {
        "included": true,
        "base": 0,
        "member": 8,
        "employee": 4,
        "asset": 2,
        "vehicle": 15
      }
    },
    "rating": 5,
    "reviews": 0,
    "clients": 0
  },
  {
    "id": "storno-cat-5",
    "slug": "pavyzdys-iv-it",
    "mark": "5",
    "name": "Savarankiškas buhalteris Nr. 5 (IV)",
    "legalForm": "Individuali veikla",
    "tag": "Laisvai samdomiems ir IT",
    "contractMode": "standard",
    "desc": "Greita skaitmeninė apskaita programuotojams, kūrėjams ir mažoms MB.",
    "summary": "Savarankiškas buhalteris, dirbantis su IV pažymomis, PVM/SVS sandoriais su užsienio užsakovais ir mažosiomis bendrijomis be popierizmo.",
    "features": [
      "Patirtis su ES / JAV paslaugų eksportu",
      "Aiškios kainos IV (nuo 35 €) ir MB (nuo 85 €)",
      "Nuotolinis dokumentų perdavimas"
    ],
    "highlights": [
      "Minimali biurokratija ir aiškus mėnesio kalendorius"
    ],
    "software": [
      "B1",
      "Site.pro"
    ],
    "legalForms": [
      "Individuali veikla",
      "MB"
    ],
    "workStyle": {
      "focus": "IT specialistai, dizaineriai, rinkodaros ir konsultacijų veikla",
      "documents": "100 % nuotolinis dokumentų perdavimas",
      "communication": "Operatyvus bendravimas el. paštu ir vaizdo skambučiais"
    },
    "pricing": {
      "model": "package",
      "base": 85,
      "minimum": 35,
      "baseByForm": {
        "iv_no_vat": 35,
        "iv_vat": 60,
        "mb_no_vat": 85,
        "mb_vat": 115,
        "uab_no_vat": 105,
        "uab_vat": 135,
        "ii_no_vat": 72,
        "ii_vat": 98,
        "vsi_no_vat": 78,
        "vsi_vat": 102
      },
      "included": {
        "invoices": 15,
        "bank": 20,
        "employees": 0
      },
      "rates": {
        "invoice": 1.2,
        "bankImport": 0.25,
        "bankPdf": 0.6,
        "employee": 18,
        "paidMember": 7,
        "svs": 8,
        "cash": 0.9,
        "register": null,
        "asset": 1,
        "vehicle": 5,
        "trip": 6,
        "fx": 1.2,
        "euReport": 6,
        "oss": null,
        "stock": null,
        "stockSummary": 10,
        "access": 5,
        "hr": 10,
        "report": 18,
        "intrastat": null,
        "bankPayment": 2,
        "bClass": 4
      },
      "annual": {
        "included": false,
        "base": 80,
        "member": 7,
        "employee": 4,
        "asset": 2,
        "vehicle": 14
      }
    },
    "rating": 5,
    "reviews": 0,
    "clients": 0
  },
  {
    "id": "storno-cat-6",
    "slug": "pavyzdys-uab-finansai",
    "mark": "6",
    "name": "Buhalterinė įmonė Nr. 6 (UAB)",
    "legalForm": "UAB",
    "tag": "Apskaita ir finansų analizė",
    "contractMode": "custom_pdf",
    "templateName": "pavyzdine-sutartis-finansai.pdf",
    "desc": "Buhalterinė apskaita su mėnesinėmis pelno ir pinigų srautų suvestinėmis vadovams.",
    "summary": "Komandoms ir augančioms UAB bei MB, kurioms svarbu ne tik deklaracijos, bet ir reguliari finansinių rodiklių analizė.",
    "features": [
      "Mėnesinės P&L ir pinigų srautų ataskaitos",
      "Įskaičiuota 30 sąskaitų ir 1 darbuotojas",
      "Finansų specialisto įžvalgos vadovybei"
    ],
    "highlights": [
      "Mėnesinės pelno ir pinigų srautų suvestinės vadovams"
    ],
    "software": [
      "B1",
      "Rivilė"
    ],
    "legalForms": [
      "UAB",
      "MB",
      "VšĮ"
    ],
    "workStyle": {
      "focus": "Komandas turinčios UAB, MB ir augančios paslaugų įmonės",
      "documents": "Centralizuotas dokumentų surinkimas ir mėnesio uždarymas",
      "communication": "Periodinės finansinių rezultatų apžvalgos"
    },
    "pricing": {
      "model": "package",
      "base": 100,
      "minimum": 48,
      "baseByForm": {
        "iv_no_vat": 48,
        "iv_vat": 72,
        "mb_no_vat": 98,
        "mb_vat": 128,
        "uab_no_vat": 120,
        "uab_vat": 150,
        "ii_no_vat": 85,
        "ii_vat": 110,
        "vsi_no_vat": 90,
        "vsi_vat": 115
      },
      "included": {
        "invoices": 30,
        "bank": 25,
        "employees": 1
      },
      "rates": {
        "invoice": 1.4,
        "bankImport": 0.3,
        "bankPdf": 0.65,
        "employee": 20,
        "paidMember": 8,
        "svs": 10,
        "cash": 0.8,
        "register": 5,
        "asset": 1,
        "vehicle": 5,
        "trip": 6,
        "fx": 1.5,
        "euReport": 8,
        "oss": 25,
        "stock": 25,
        "stockSummary": 10,
        "access": 5,
        "hr": 10,
        "report": 15,
        "intrastat": 20,
        "bankPayment": 2,
        "bClass": 6
      },
      "annual": {
        "included": false,
        "base": 140,
        "member": 8,
        "employee": 4,
        "asset": 2,
        "vehicle": 15
      }
    },
    "rating": 5,
    "reviews": 0,
    "clients": 0
  },
  {
    "id": "storno-cat-7",
    "slug": "pavyzdys-mb-smulkiam-verslui",
    "mark": "7",
    "name": "Apskaitos bendrija Nr. 7 (MB)",
    "legalForm": "MB",
    "tag": "Smulkiajam verslui ir VšĮ",
    "contractMode": "standard",
    "desc": "Šilta, suprantama buhalterija mažoms įmonėms, VšĮ ir individualiai veiklai.",
    "summary": "Aiškus bendravimas be sudėtingo žargono. Padedame perimti apskaitą iš ankstesnio buhalterio ir susitvarkyti kasdienius dokumentų procesus.",
    "features": [
      "Sklandus apskaitos perėmimas iš kito buhalterio",
      "Aptarnauja IV, MB, UAB, IĮ ir VšĮ",
      "Aiškūs priminimai prieš deklaracijų datas"
    ],
    "highlights": [
      "Aiškūs priminimai prieš kiekvieną deklaracijų datą"
    ],
    "software": [
      "Site.pro",
      "B1"
    ],
    "legalForms": [
      "Individuali veikla",
      "MB",
      "UAB",
      "IĮ",
      "VšĮ"
    ],
    "workStyle": {
      "focus": "Smulkusis paslaugų, grožio, mokymų ir VšĮ sektorius",
      "documents": "Paprastas dokumentų įkėlimas internetu",
      "communication": "Tiesioginis ryšys telefonu ir el. paštu"
    },
    "pricing": {
      "model": "package",
      "base": 88,
      "minimum": 40,
      "baseByForm": {
        "iv_no_vat": 40,
        "iv_vat": 64,
        "mb_no_vat": 88,
        "mb_vat": 118,
        "uab_no_vat": 108,
        "uab_vat": 138,
        "ii_no_vat": 74,
        "ii_vat": 99,
        "vsi_no_vat": 78,
        "vsi_vat": 104
      },
      "included": {
        "invoices": 15,
        "bank": 20,
        "employees": 1
      },
      "rates": {
        "invoice": 1.25,
        "bankImport": 0.3,
        "bankPdf": 0.6,
        "employee": 18,
        "paidMember": 8,
        "svs": 10,
        "cash": 0.75,
        "register": 5,
        "asset": 1,
        "vehicle": 5,
        "trip": 6,
        "fx": 1.5,
        "euReport": 8,
        "oss": 24,
        "stock": 24,
        "stockSummary": 10,
        "access": 5,
        "hr": 10,
        "report": 20,
        "intrastat": null,
        "bankPayment": 1.5,
        "bClass": 5
      },
      "annual": {
        "included": true,
        "base": 0,
        "member": 8,
        "employee": 4,
        "asset": 2,
        "vehicle": 15
      }
    },
    "rating": 5,
    "reviews": 0,
    "clients": 0
  },
  {
    "id": "storno-cat-8",
    "slug": "pavyzdys-uab-transportas",
    "mark": "8",
    "name": "Buhalterinė įmonė Nr. 8 (UAB)",
    "legalForm": "UAB",
    "tag": "Transportui ir statybai",
    "contractMode": "standard",
    "desc": "Apskaita transporto, statybos ir gamybos įmonėms su kuro bei komandiruočių apskaita.",
    "summary": "Specializuota apskaitos įmonė, turinti ilgametę patirtį su transporto priemonėmis, kuro normomis, dienpinigiais, komandiruotėmis ir objektų apskaita.",
    "features": [
      "Kuro, transporto ir komandiruočių apskaita",
      "Darbas su didesniu darbuotojų skaičiumi",
      "Skaidri Storno kintamųjų kainodara"
    ],
    "highlights": [
      "Patirtis su statybos, logistikos ir gamybos UAB"
    ],
    "software": [
      "Rivilė",
      "ROBO"
    ],
    "legalForms": [
      "UAB",
      "MB",
      "IĮ"
    ],
    "workStyle": {
      "focus": "Logistika, statyba, gamyba ir komandinis verslas",
      "documents": "Struktūrizuotas dokumentų perdavimas kartą per savaitę arba mėnesį",
      "communication": "Priskirtas vyresnysis buhalteris"
    },
    "pricing": {
      "model": "itemized",
      "base": 95,
      "minimum": 45,
      "baseByForm": {
        "iv_no_vat": 45,
        "iv_vat": 70,
        "mb_no_vat": 95,
        "mb_vat": 125,
        "uab_no_vat": 115,
        "uab_vat": 145,
        "ii_no_vat": 82,
        "ii_vat": 108,
        "vsi_no_vat": 85,
        "vsi_vat": 112
      },
      "included": {
        "invoices": 0,
        "bank": 0,
        "employees": 0
      },
      "rates": {
        "invoice": 1.3,
        "bankImport": 0.3,
        "bankPdf": 0.65,
        "employee": 17,
        "paidMember": 8,
        "svs": 10,
        "cash": 0.8,
        "register": 5,
        "asset": 1,
        "vehicle": 4,
        "trip": 5,
        "fx": 1.4,
        "euReport": 8,
        "oss": 24,
        "stock": 22,
        "stockSummary": 9,
        "access": 5,
        "hr": 9,
        "report": 20,
        "intrastat": 15,
        "bankPayment": 2,
        "bClass": 5
      },
      "annual": {
        "included": false,
        "base": 110,
        "member": 8,
        "employee": 4,
        "asset": 2,
        "vehicle": 12
      }
    },
    "rating": 5,
    "reviews": 0,
    "clients": 0
  }
];
