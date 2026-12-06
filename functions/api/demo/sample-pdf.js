// Tik testinės aplinkos (APP_ENV=test) maršrutas: sugeneruoja užpildytą PDF pavyzdį
// peržiūrai ir atsisiuntimui naršyklėje. Produkcijoje _middleware.js blokuoja /api/demo/*.
import { renderStandardContract, renderCustomOrderAppendix } from '../../_lib/contract-template.js';
import { isProduction, notFound } from '../../_lib/http.js';

export async function onRequestGet({ request, env }) {
  if (isProduction(env)) return notFound();
  const url = new URL(request.url);
  const type = url.searchParams.get('type') === 'appendix' ? 'appendix' : 'standard';

  const partner = {
    name: 'UAB „Tiksli apskaita“',
    legalForm: 'UAB',
    code: '304567890',
    vat: 'LT100012345611',
    address: 'Gedimino pr. 1, LT-01103 Vilnius',
    representative: 'Tomas Kazlauskas',
    position: 'Direktorius',
    basis: 'bendrovės įstatus',
    email: 'apskaita@tiksliapskaita.lt',
    phone: '+370 612 34567',
    pricing: {
      model: 'package',
      includedMode: 'separate',
      minimum: 50,
      baseByForm: { iv_no_vat: 45, iv_vat: 70, mb_no_vat: 90, mb_vat: 115, uab_no_vat: 110, uab_vat: 135, ii_no_vat: 85, ii_vat: 110, vsi_no_vat: 80, vsi_vat: 105 },
      included: { purchases: 10, sales: 10, bank: 20, employees: 1 },
      rates: {
        purchaseInvoice: 1.5, saleInvoice: 1.0, bankImport: 0.3, bankPdf: 0.65,
        employee: 18, paidMember: 10, bankPayment: 2.0, fx: 2.5, oss: 25,
        stockSummary: 0, hourly: 65,
      },
      oneOff: { hireFire: 20, interimReport: 120, extraDeclaration: 25, docPrep: 0 },
    },
  };

  const client = {
    name: 'Viktorija Andrulytė',
    legalForm: 'Individuali veikla',
    code: '1455349',
    vat: '',
    address: 'Vilnius, Lietuvos Respublika',
    representative: 'Viktorija Andrulytė',
    position: 'Individualios veiklos vykdytoja',
    basis: 'individualios veiklos pažymą',
    email: 'info@storno.lt',
    phone: '+370 641 11306',
  };

  const summary = {
    legalForm: 'Individuali veikla',
    vat: 'Ne PVM mokėtojas',
    industry: 'Paslaugos ir konsultacijos',
    situation: 'Nuolatinė mėnesinė apskaita',
    employees: 0,
    purchases: 12,
    sales: 15,
    bank: 28,
    bankPayments: 4,
    extraScope: 'užsienio valiutos operacijos (2)',
    startDate: '2027-01-01',
    hourlyRate: 65,
    oneOff: partner.pricing.oneOff,
  };

  const pdfBytes = type === 'appendix'
    ? await renderCustomOrderAppendix({
        number: 'STORNO-20261202-PR1',
        date: new Date('2026-12-02T12:00:00Z'),
        client,
        partner,
        priceEur: 68.40,
        annualEur: 45,
        summary,
        templateName: 'UAB-Tiksli-apskaita-sutartis.pdf',
        demo: false,
      })
    : await renderStandardContract({
        number: 'STORNO-20261202-PAV',
        date: new Date('2026-12-02T12:00:00Z'),
        client,
        partner,
        priceEur: 68.40,
        annualEur: 45,
        summary,
        demo: false,
      });

  const filename = type === 'appendix'
    ? 'Storno_priedas_nr1_pavyzdys.pdf'
    : 'Storno_standartine_sutartis_pavyzdys.pdf';

  return new Response(pdfBytes, {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="${filename}"`,
      'Cache-Control': 'no-store',
    },
  });
}
