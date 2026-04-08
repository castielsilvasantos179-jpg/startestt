/**
 * api/routes.js
 * Rotas de API para pagamentos PIX via AnubisPay
 */

const express = require('express');
const router = express.Router();

// ─── POST /api/create-pix ────────────────────────────────────────────────────
/**
 * Cria uma transação PIX na AnubisPay
 * Body: { amount, customer, items, shipping, metadata }
 */
router.post('/create-pix', async (req, res) => {
  try {
    const body = req.body || {};
    console.log('[create-pix] Recebido:', JSON.stringify(body));

    const publicKey = process.env.ANUBISPAY_PUBLIC_KEY;
    const secretKey = process.env.ANUBISPAY_SECRET_KEY;

    if (!publicKey || !secretKey || publicKey === 'sua_public_key_aqui') {
      return res.status(500).json({ error: 'Chaves AnubisPay não configuradas. Edite o arquivo .env' });
    }

    const auth = 'Basic ' + Buffer.from(`${publicKey}:${secretKey}`).toString('base64');

    // Normalizar CPF
    const cpfRaw = body.customer?.document || '';
    const cpfDigits = String(cpfRaw).replace(/\D/g, '');

    // Normalizar telefone (AnubisPay espera 11 dígitos: 11999999999)
    const phoneRaw = body.customer?.phone || '';
    const phoneDigits = String(phoneRaw).replace(/\D/g, '');
    const phone = (phoneDigits.length === 13 && phoneDigits.startsWith('55')) ? phoneDigits.substring(2) : phoneDigits;

    // Mapear itens para o formato AnubisPay
    const items = (body.items || []).map(item => ({
      title: item.name || item.title || 'Produto',
      quantity: parseInt(item.quantity) || 1,
      unitPrice: parseInt(item.unit_price || item.unitPrice) || 0,
      tangible: true,
      externalRef: item.externalRef || `item-${Date.now()}`
    }));

    // Montar payload AnubisPay
    const anubisPayload = {
      amount: parseInt(body.amount), // em centavos
      paymentMethod: 'pix',
      postbackUrl: process.env.ANUBISPAY_POSTBACK_URL || `http://localhost:${process.env.PORT || 3000}/webhook/payment`,
      customer: {
        name: body.customer?.name || '',
        email: body.customer?.email || '',
        phone: phone,
        document: {
          type: cpfDigits.length === 11 ? 'cpf' : 'cnpj',
          number: cpfDigits
        }
      },
      items: items,
      shipping: {
        fee: 0,
        address: {
          street: body.shipping?.street || '',
          streetNumber: body.shipping?.street_number || body.shipping?.streetNumber || 'S/N',
          complement: body.shipping?.complement || '',
          zipCode: (body.shipping?.zip_code || body.shipping?.zipCode || '').replace(/\D/g, ''),
          neighborhood: body.shipping?.neighborhood || '',
          city: body.shipping?.city || '',
          state: (body.shipping?.state || '').substring(0, 2).toUpperCase(),
          country: 'BR'
        }
      },
      pix: {
        expiresInDays: body.pix?.expiresInDays || 1
      },
      metadata: JSON.stringify(body.metadata || { product: 'Starlink' }),
      externalRef: body.externalRef || `ORD-${Date.now()}`
    };

    console.log('[create-pix] Payload AnubisPay:', JSON.stringify(anubisPayload));

    const response = await fetch('https://api.anubispay.com.br/v1/transactions', {
      method: 'POST',
      headers: {
        'Authorization': auth,
        'Content-Type': 'application/json',
        'Accept': 'application/json'
      },
      body: JSON.stringify(anubisPayload)
    });

    const text = await response.text();
    console.log('[create-pix] Resposta AnubisPay status:', response.status, 'body:', text);

    let json;
    try { json = JSON.parse(text); } catch (e) { json = { raw: text }; }

    // Normalizar resposta para o frontend
    if (json && json.id) {
      if (json.status === 'paid' || json.status === 'approved') {
        json.status = 'PAID';
      }

      const pixObj = json.pix || {};
      
      if (!json.transactionId) json.transactionId = json.id;
      if (!json.calculatedAmount) json.calculatedAmount = json.amount;
      
      if (!json.pixCode) json.pixCode = pixObj.qrcode || pixObj.qr_code || null;
      if (!json.pixQrCodeUrl) {
        json.pixQrCodeUrl = pixObj.qrcode_url || pixObj.qr_code_url || 
                           (json.pixCode ? `https://api.qrserver.com/v1/create-qr-code/?size=250x250&data=${encodeURIComponent(json.pixCode)}` : null);
      }
    }

    return res.status(response.status).json(json);
  } catch (err) {
    console.error('[create-pix] Erro:', err);
    return res.status(500).json({ error: 'Erro interno', detail: String(err) });
  }
});

// ─── GET /api/transaction/:id ────────────────────────────────────────────────
/**
 * Consulta o status de uma transação na AnubisPay
 */
router.get('/transaction/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const publicKey = process.env.ANUBISPAY_PUBLIC_KEY;
    const secretKey = process.env.ANUBISPAY_SECRET_KEY;
    
    if (!publicKey || !secretKey) {
      return res.status(500).json({ error: 'Chaves AnubisPay não configuradas' });
    }
    
    const auth = 'Basic ' + Buffer.from(`${publicKey}:${secretKey}`).toString('base64');

    const response = await fetch(`https://api.anubispay.com.br/v1/transactions/${id}`, {
      method: 'GET',
      headers: {
        'Authorization': auth,
        'Accept': 'application/json'
      }
    });

    const text = await response.text();
    let json;
    try { json = JSON.parse(text); } catch (e) { json = { raw: text }; }
    
    // Normalizar resposta para o frontend
    if (json && json.id) {
      if (json.status === 'paid' || json.status === 'approved') {
        json.status = 'PAID';
      }

      const pixObj = json.pix || {};
      
      if (!json.transactionId) json.transactionId = json.id;
      if (!json.calculatedAmount) json.calculatedAmount = json.amount;
      
      if (!json.pixCode) json.pixCode = pixObj.qrcode || pixObj.qr_code || null;
      if (!json.pixQrCodeUrl) {
        json.pixQrCodeUrl = pixObj.qrcode_url || pixObj.qr_code_url || 
                           (json.pixCode ? `https://api.qrserver.com/v1/create-qr-code/?size=250x250&data=${encodeURIComponent(json.pixCode)}` : null);
      }
    }
    
    return res.status(response.status || 200).json(json);
  } catch (err) {
    return res.status(500).json({ error: 'Erro ao consultar transação', detail: String(err) });
  }
});

module.exports = router;
