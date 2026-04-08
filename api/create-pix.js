/**
 * api/create-pix.js
 * Função Serverless para Vercel - Cria transação PIX na AnubisPay
 */

module.exports = async (req, res) => {
  // Apenas POST é permitido
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Método não permitido' });
  }

  try {
    const body = req.body || {};
    console.log('[create-pix] Recebido:', JSON.stringify(body));

    const publicKey = process.env.ANUBISPAY_PUBLIC_KEY;
    const secretKey = process.env.ANUBISPAY_SECRET_KEY;

    if (!publicKey || !secretKey || publicKey === 'sua_public_key_aqui') {
      return res.status(500).json({ 
        error: 'Chaves AnubisPay não configuradas. Configure as variáveis de ambiente ANUBISPAY_PUBLIC_KEY e ANUBISPAY_SECRET_KEY no Vercel.' 
      });
    }

    // A documentação diz: publicKey como username e secretKey como password
    const auth = 'Basic ' + Buffer.from(`${publicKey}:${secretKey}`).toString('base64');

    // Normalizar CPF
    const cpfRaw = body.customer?.document || '';
    const cpfDigits = String(cpfRaw).replace(/\D/g, '');

    // Normalizar telefone (AnubisPay espera formato 11999999999)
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
      postbackUrl: process.env.ANUBISPAY_POSTBACK_URL || `${req.headers['x-forwarded-proto'] || 'https'}://${req.headers.host}/api/webhook`,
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
        // A documentação mostra expiresInDays (int32). 
        // Vamos usar 1 dia como padrão se não for informado.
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
    try { 
      json = JSON.parse(text); 
    } catch (e) { 
      json = { error: 'Resposta inválida da AnubisPay', raw: text }; 
    }

    // Normalizar resposta para o frontend
    if (json && json.id) {
      if (json.status === 'paid' || json.status === 'approved') {
        json.status = 'PAID';
      }

      const pixObj = json.pix || {};
      
      if (!json.transactionId) json.transactionId = json.id;
      if (!json.calculatedAmount) json.calculatedAmount = json.amount;
      
      // Ajustar campos de código PIX baseados na resposta real da API
      if (!json.pixCode) json.pixCode = pixObj.qrcode || pixObj.qr_code || null;
      if (!json.pixQrCodeUrl) {
        json.pixQrCodeUrl = pixObj.qrcode_url || pixObj.qr_code_url || 
                           (json.pixCode ? `https://api.qrserver.com/v1/create-qr-code/?size=250x250&data=${encodeURIComponent(json.pixCode)}` : null);
      }
    }

    // Retornar o status original da API para ajudar no debug (ex: 424, 400)
    return res.status(response.status).json(json);
  } catch (err) {
    console.error('[create-pix] Erro:', err);
    return res.status(500).json({ error: 'Erro interno', detail: String(err) });
  }
};
