// Viešas maršrutas: sugeneruoja sutarties PDF pavyzdį su išgalvotais duomenimis, kad
// buhalteris prieš registraciją galėtų peržiūrėti standartinę sutartį ir užsakymo priedą.
import { renderStandardContract, renderCustomOrderAppendix } from '../_lib/contract-template.js';

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const type = url.searchParams.get('type') === 'appendix' ? 'appendix' : 'standard';

  const partner = {
    name: '______________',
    legalForm: '',
    code: '______________',
    vat: '______________',
    address: '______________',
    representative: '______________',
    position: '______________',
    basis: '______________',
    email: '______________',
    phone: '______________',
    pricing: {
      model: 'package',
      includedMode: 'separate',
      minimum: 0,
      baseByForm: { iv_no_vat: 0, iv_vat: 0, mb_no_vat: 0, mb_vat: 0, uab_no_vat: 0, uab_vat: 0, ii_no_vat: 0, ii_vat: 0, vsi_no_vat: 0, vsi_vat: 0 },
      included: { purchases: 0, sales: 0, bank: 0, employees: 0 },
      rates: {
        purchaseInvoice: 0, saleInvoice: 0, bankImport: 0, bankPdf: 0,
        employee: 0, paidMember: 0, bankPayment: 0, fx: 0, oss: 0,
        stockSummary: 0, hourly: 0,
      },
      oneOff: { hireFire: 0, interimReport: 0, extraDeclaration: 0, docPrep: 0 },
    },
  };

  const client = {
    name: '______________',
    legalForm: '',
    code: '______________',
    vat: '______________',
    address: '______________',
    representative: '______________',
    position: '______________',
    basis: '______________',
    email: '______________',
    phone: '______________',
  };

  const summary = {
    legalForm: '______________',
    vat: '______________',
    industry: '______________',
    situation: '______________',
    employees: 0,
    purchases: 0,
    sales: 0,
    bank: 0,
    startDate: '______________',
    hourlyRate: 0,
    oneOff: partner.pricing.oneOff,
  };

  const pdfBytes = type === 'appendix'
    ? await renderCustomOrderAppendix({
        number: 'STORNO-PR1-PAVYZDYS',
        date: new Date('2026-12-02T12:00:00Z'),
        client,
        partner,
        priceEur: 0,
        annualEur: 0,
        summary,
        templateName: '______________',
        demo: false,
        sample: true,
      })
    : await renderStandardContract({
        number: 'STORNO-PAVYZDYS',
        date: new Date('2026-12-02T12:00:00Z'),
        client,
        partner,
        priceEur: 0,
        annualEur: 0,
        summary,
        demo: false,
        sample: true,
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
