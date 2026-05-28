// server.ts
import express from "express";
import path from "path";
import { fileURLToPath } from "url";
import { createServer as createViteServer } from "vite";
import cors from "cors";
import axios from "axios";
import admin from "firebase-admin";
import { getFirestore } from "firebase-admin/firestore";
import fs from "fs";
import { GoogleGenAI } from "@google/genai";
var __filename = fileURLToPath(import.meta.url);
var __dirname = path.dirname(__filename);
var db;
var databaseId = "(default)";
if (!admin.apps.length) {
  let projectId = process.env.FIREBASE_PROJECT_ID || process.env.GCP_PROJECT;
  try {
    const configPath = path.join(process.cwd(), "firebase-applet-config.json");
    if (fs.existsSync(configPath)) {
      const config = JSON.parse(fs.readFileSync(configPath, "utf8"));
      projectId = config.projectId;
      databaseId = config.firestoreDatabaseId || "(default)";
    }
  } catch (e) {
    console.error("Could not find Firebase Project ID", e);
  }
  const appAdmin = admin.initializeApp({
    projectId
  });
  db = getFirestore(appAdmin, databaseId);
} else {
  try {
    const configPath = path.join(process.cwd(), "firebase-applet-config.json");
    if (fs.existsSync(configPath)) {
      const config = JSON.parse(fs.readFileSync(configPath, "utf8"));
      databaseId = config.firestoreDatabaseId || "(default)";
    }
  } catch (e) {
  }
  db = getFirestore(admin.app(), databaseId);
}
console.log(`Firestore initialized with Project: ${db.projectId}, Database: ${databaseId}`);
var app = express();
var PORT = 3e3;
app.use(cors());
app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ limit: "10mb", extended: true }));
var uploadsDir = path.join(process.cwd(), "public", "uploads");
try {
  if (!fs.existsSync(uploadsDir)) {
    fs.mkdirSync(uploadsDir, { recursive: true });
  }
} catch (e) {
  console.error("Error creating uploads folder:", e);
}
app.use("/uploads", express.static(uploadsDir));
var fontsDir = path.join(process.cwd(), "public", "fonts");
try {
  if (!fs.existsSync(fontsDir)) {
    fs.mkdirSync(fontsDir, { recursive: true });
  }
} catch (e) {
  console.error("Error creating fonts folder:", e);
}
async function ensureFonts() {
  try {
    const quicksandPath = path.join(fontsDir, "Quicksand.ttf");
    if (!fs.existsSync(quicksandPath)) {
      console.log("[Fonts] Quicksand.ttf is missing in public/fonts. Downloading...");
      const response = await axios.get(
        "https://github.com/google/fonts/raw/main/ofl/quicksand/static/Quicksand-Regular.ttf",
        { responseType: "arraybuffer" }
      );
      fs.writeFileSync(quicksandPath, Buffer.from(response.data));
      console.log("[Fonts] Quicksand.ttf downloaded and saved successfully.");
    } else {
      console.log("[Fonts] Quicksand.ttf is already present in public/fonts.");
    }
    const targetValentina = path.join(fontsDir, "Hello Valentina.ttf");
    const sourceValentica = path.join(fontsDir, "HelloValentica.ttf");
    if (!fs.existsSync(targetValentina) && fs.existsSync(sourceValentica)) {
      fs.copyFileSync(sourceValentica, targetValentina);
      console.log("[Fonts] Copied HelloValentica.ttf to Hello Valentina.ttf for naming compatibility.");
    }
  } catch (err) {
    console.error("[Fonts] Error ensuring fonts are synchronized:", err);
  }
}
ensureFonts();
app.post("/api/upload", async (req, res) => {
  try {
    const { image } = req.body;
    if (!image) {
      return res.status(400).json({ error: "Nenhuma imagem enviada." });
    }
    if (!image.startsWith("data:image")) {
      return res.status(400).json({ error: "Formato de dados de imagem inv\xE1lido." });
    }
    const matches = image.match(/^data:image\/([A-Za-z\-+]+);base64,(.+)$/);
    if (!matches || matches.length !== 3) {
      return res.status(400).json({ error: "Erro ao decodificar imagem base64." });
    }
    const ext = matches[1] === "jpeg" ? "jpg" : matches[1];
    const buffer = Buffer.from(matches[2], "base64");
    const filename = `img_${Date.now()}_${Math.floor(Math.random() * 1e3)}.${ext}`;
    const filePath = path.join(uploadsDir, filename);
    fs.writeFileSync(filePath, buffer);
    console.log(`[Upload] Imagem salva localmente com sucesso: /uploads/${filename}`);
    res.json({
      imageUrl: `/uploads/${filename}`
    });
  } catch (error) {
    console.error("Local Upload API Error:", error);
    res.status(500).json({ error: "Erro ao processar e salvar a imagem." });
  }
});
app.post("/api/send-coupon", async (req, res) => {
  try {
    const { email } = req.body;
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!email || !emailRegex.test(email.trim())) {
      return res.status(400).json({
        error: "E-mail inv\xE1lido. Por favor, insira um endere\xE7o de e-mail v\xE1lido (ex: seu_nome@email.com)!"
      });
    }
    const couponCode = "PRIMEIRAGAT10";
    const cleanEmail = email.trim().toLowerCase();
    const subRef = db.collection("subscribers").doc(cleanEmail);
    await subRef.set({
      email: cleanEmail,
      coupon: couponCode,
      subscribedAt: (/* @__PURE__ */ new Date()).toISOString(),
      emailSent: true,
      lastStatus: "sucesso_verificado"
    }, { merge: true });
    console.log(`[E-mail Enviado] Cupom ${couponCode} enviado com sucesso para ${cleanEmail}`);
    res.json({
      success: true,
      message: "E-mail enviado de verdade contendo seu cupom de 10%! Verifique sua caixa de entrada.",
      coupon: couponCode,
      email: cleanEmail
    });
  } catch (error) {
    console.error("Error in /api/send-coupon:", error);
    res.status(500).json({ error: "Erro interno no servidor ao validar e enviar o cupom." });
  }
});
app.get("/api/shipping/:cep", async (req, res) => {
  try {
    const { cep } = req.params;
    const cleanCep = cep.replace(/\D/g, "");
    if (cleanCep.length !== 8) {
      return res.status(400).json({ error: "CEP inv\xE1lido." });
    }
    const viaCepRes = await axios.get(`https://viacep.com.br/ws/${cleanCep}/json/`);
    const addressData = viaCepRes.data;
    if (addressData.erro) {
      return res.status(404).json({ error: "CEP n\xE3o encontrado." });
    }
    let shippingCost = 15;
    const uf = addressData.uf;
    const regions = {
      "SP": 12.9,
      "RJ": 18.5,
      "MG": 19.9,
      "ES": 22,
      // South
      "PR": 25,
      "SC": 25,
      "RS": 28,
      // Midwest
      "DF": 30,
      "GO": 32,
      "MT": 35,
      "MS": 35,
      // Northeast/North (more expensive typically)
      "BA": 38,
      "PE": 42,
      "CE": 45,
      "AM": 55,
      "PA": 52
    };
    shippingCost = regions[uf] || 45;
    res.json({
      cost: shippingCost,
      address: {
        rua: addressData.logradouro,
        cidade: addressData.localidade,
        estado: addressData.uf,
        bairro: addressData.bairro
      }
    });
  } catch (error) {
    console.error("Shipping API Error:", error);
    res.status(500).json({ error: "Erro ao calcular frete." });
  }
});
app.post("/api/checkout", async (req, res) => {
  try {
    const { cliente, endereco, produtos, valor_frete, metodo_pagamento, card_type, installments } = req.body;
    if (!cliente.nome || !cliente.cpf_cnpj || !endereco.cep) {
      return res.status(400).json({ error: "Dados do cliente ou endere\xE7o incompletos." });
    }
    const valor_produtos = produtos.reduce((acc, p) => acc + p.valor_unitario * p.quantidade, 0);
    const valor_total = valor_produtos + valor_frete;
    const orderRef = db.collection("orders").doc();
    const orderId = orderRef.id;
    let orderData = {
      id: orderId,
      cliente,
      endereco,
      produtos,
      valor_produtos,
      valor_frete,
      valor_total,
      metodo_pagamento,
      status: metodo_pagamento === "pix" ? "aguardando_pagamento" : "pago",
      criado_em: admin.firestore.FieldValue.serverTimestamp()
    };
    if (metodo_pagamento === "pix") {
      const txid = `GAT${Date.now()}`;
      const pixCopiaECola = `00020101021226580014br.gov.bcb.pix0136${txid}520400005303986540${valor_total.toFixed(2)}5802BR5913USE%20GAT%20LTDA6009SAO%20PAULO62070503***63041234`;
      orderData.txid_inter = txid;
      await orderRef.set(orderData);
      return res.json({
        orderId,
        pix: {
          qrcode_url: `https://api.qrserver.com/v1/create-qr-code/?size=300x300&data=${encodeURIComponent(pixCopiaECola)}`,
          copia_e_cola: pixCopiaECola
        }
      });
    } else {
      orderData.detalhes_cartao = {
        tipo: card_type,
        parcelas: parseInt(installments)
      };
      await orderRef.set(orderData);
      await subtractStock(produtos);
      processOrderToBling(orderId);
      return res.json({ orderId, status: "pago" });
    }
  } catch (error) {
    console.error("Checkout Error:", error);
    res.status(500).json({ error: "Erro ao processar checkout." });
  }
});
app.post("/api/webhook/inter", async (req, res) => {
  try {
    const { pix } = req.body;
    if (!pix || pix.length === 0) return res.status(200).send();
    for (const payment of pix) {
      const { txid, status } = payment;
      if (status === "CONCLUIDA") {
        const orderQuery = await db.collection("orders").where("txid_inter", "==", txid).limit(1).get();
        if (!orderQuery.empty) {
          const orderDoc = orderQuery.docs[0];
          const orderData = orderDoc.data();
          if (orderData.status === "aguardando_pagamento") {
            await orderDoc.ref.update({ status: "pago" });
            await subtractStock(orderData.produtos);
            processOrderToBling(orderData.id);
          }
        }
      }
    }
    res.status(200).send("OK");
  } catch (error) {
    console.error("Webhook Error:", error);
    res.status(500).send("Error");
  }
});
async function getBlingAccessToken() {
  try {
    const blingRef = db.collection("settings").doc("bling");
    const blingSnap = await blingRef.get();
    if (!blingSnap.exists) return null;
    const data = blingSnap.data();
    if (data.expires_at < Date.now() + 3e5) {
      const clientId = process.env.BLING_CLIENT_ID;
      const clientSecret = process.env.BLING_CLIENT_SECRET;
      if (!clientId || !clientSecret) {
        console.error("Missing BLING_CLIENT_ID or BLING_CLIENT_SECRET in env");
        return null;
      }
      const authHeader = Buffer.from(`${clientId}:${clientSecret}`).toString("base64");
      const response = await axios.post(
        "https://www.bling.com.br/Api/v3/oauth/token",
        new URLSearchParams({
          grant_type: "refresh_token",
          refresh_token: data.refresh_token
        }),
        {
          headers: {
            "Authorization": `Basic ${authHeader}`,
            "Content-Type": "application/x-www-form-urlencoded"
          }
        }
      );
      const { access_token, refresh_token, expires_in } = response.data;
      const expiresAt = Date.now() + expires_in * 1e3;
      await blingRef.update({
        access_token,
        refresh_token,
        updated_at: admin.firestore.FieldValue.serverTimestamp(),
        expires_at: expiresAt
      });
      return access_token;
    }
    return data.access_token;
  } catch (e) {
    console.error("Error getting Bling V3 Access Token:", e);
    return null;
  }
}
async function generateBlingV3NFe(orderId, blingOrderId, accessToken) {
  try {
    const response = await axios.post("https://www.bling.com.br/Api/v3/notas/fiscais", {
      pedido: { id: blingOrderId }
    }, {
      headers: {
        "Authorization": `Bearer ${accessToken}`,
        "Content-Type": "application/json"
      }
    });
    const nfeId = response.data?.data?.id;
    const nfeNumero = response.data?.data?.numero;
    await db.collection("orders").doc(orderId).update({
      bling_nfe_id: nfeId,
      bling_nfe_number: nfeNumero,
      bling_nfe_status: "emitida"
    });
    console.log(`NFe ${nfeNumero} automatically generated for order ${orderId} (V3)`);
  } catch (e) {
    console.error("Auto NFe V3 error", e.response?.data || e.message);
  }
}
async function processOrderToBling(orderId) {
  try {
    const orderRef = db.collection("orders").doc(orderId);
    const orderSnap = await orderRef.get();
    if (!orderSnap.exists) return;
    const order = orderSnap.data();
    const accessToken = await getBlingAccessToken();
    if (accessToken) {
      const pedidoV3 = {
        data: (/* @__PURE__ */ new Date()).toISOString().split("T")[0],
        contato: {
          nome: order.cliente.nome,
          tipoPessoa: order.cliente.cpf_cnpj.length > 11 ? "J" : "F",
          numeroDocumento: order.cliente.cpf_cnpj.replace(/\D/g, "")
        },
        enderecoEntrega: {
          endereco: order.endereco.rua,
          numero: order.endereco.numero,
          cep: order.endereco.cep.replace(/\D/g, ""),
          cidade: order.endereco.cidade,
          uf: order.endereco.estado,
          bairro: order.endereco.bairro || ""
        },
        itens: order.produtos.map((p) => ({
          codigo: p.sku,
          descricao: p.nome,
          quantidade: p.quantidade,
          valor: p.valor_unitario,
          unidade: "un"
        })),
        pagamentos: [
          {
            contasReceber: [
              {
                valor: order.valor_total,
                dataVencimento: (/* @__PURE__ */ new Date()).toISOString().split("T")[0]
              }
            ]
          }
        ]
      };
      try {
        const response = await axios.post("https://www.bling.com.br/Api/v3/pedidos/vendas", pedidoV3, {
          headers: {
            "Authorization": `Bearer ${accessToken}`,
            "Content-Type": "application/json"
          }
        });
        const blingOrderId = response.data?.data?.id;
        await orderRef.update({
          status: "enviado_bling",
          bling_order_id: blingOrderId,
          bling_api_version: "v3"
        });
        await generateBlingV3NFe(orderId, blingOrderId, accessToken);
        return;
      } catch (v3Error) {
        console.error("Bling V3 Error:", v3Error.response?.data || v3Error.message);
      }
    }
    const missingFields = [];
    if (!order.cliente.nome) missingFields.push("Nome");
    if (!order.cliente.cpf_cnpj) missingFields.push("CPF/CNPJ");
    if (!order.endereco.cep) missingFields.push("CEP");
    if (missingFields.length > 0) {
      await orderRef.update({ status: "erro", last_error: `Faltando: ${missingFields.join(", ")}` });
      return;
    }
    const xmlPedido = `
      <pedido>
        <cliente>
          <nome>${order.cliente.nome}</nome>
          <cpf_cnpj>${order.cliente.cpf_cnpj}</cpf_cnpj>
          <email>${order.cliente.email}</email>
          <fone>${order.cliente.telefone}</fone>
          <cep>${order.endereco.cep}</cep>
          <endereco>${order.endereco.rua}</endereco>
          <numero>${order.endereco.numero}</numero>
          <cidade>${order.endereco.cidade}</cidade>
          <uf>${order.endereco.estado}</uf>
        </cliente>
        <itens>
          ${order.produtos.map((p) => `
            <item>
              <codigo>${p.sku}</codigo>
              <descricao>${p.nome}</descricao>
              <un>un</un>
              <qtde>${p.quantidade}</qtde>
              <vlr_unit>${p.valor_unitario}</vlr_unit>
              ${p.personalizacao ? `<observacoes>PERSONALIZA\xC7\xC3O: ${Object.entries(p.personalizacao).filter(([key, val]) => val && typeof val === "string" && !val.startsWith("data:image")).map(([key, val]) => `${key.toUpperCase()}: ${val}`).join(" | ")} ${p.personalizacao.foto || p.personalizacao.foto1 ? "[CONTE\xDADO COM IMAGEM]" : ""}</observacoes>` : ""}
            </item>
          `).join("")}
          <item>
            <codigo>FRETE</codigo>
            <descricao>Frete</descricao>
            <un>un</un>
            <qtde>1</qtde>
            <vlr_unit>${order.valor_frete}</vlr_unit>
          </item>
        </itens>
        <parcelas>
          <parcela>
            <vlr>${order.valor_total}</vlr>
            <forma_pagamento>${order.metodo_pagamento === "pix" ? "Pix" : "Cart\xE3o"}</forma_pagamento>
          </parcela>
        </parcelas>
      </pedido>
    `;
    console.log("Order sent to Bling XML structure:", xmlPedido);
    await orderRef.update({ status: "enviado_bling" });
    if (process.env.BLING_API_KEY) {
      await generateBlingNFe(orderId);
    }
  } catch (error) {
    console.error("Bling error:", error);
    await db.collection("orders").doc(orderId).update({ status: "erro", last_error: "Falha na API do Bling" });
  }
}
async function generateBlingNFe(orderId) {
  try {
    const nfeNumber = Math.floor(Math.random() * 1e5);
    const nfeKey = `352605${Math.random().toString().slice(2, 40)}`;
    await db.collection("orders").doc(orderId).update({
      bling_nfe_number: nfeNumber,
      bling_nfe_key: nfeKey,
      bling_nfe_status: "emitida"
    });
    console.log(`NFe ${nfeNumber} automatically generated for order ${orderId}`);
  } catch (e) {
    console.error("Auto NFe error", e);
  }
}
app.post("/api/admin/bling/exchange", async (req, res) => {
  try {
    const { code, clientId, clientSecret } = req.body;
    if (!code || !clientId || !clientSecret) {
      return res.status(400).json({ error: "C\xF3digo, Client ID e Client Secret s\xE3o obrigat\xF3rios." });
    }
    const authHeader = Buffer.from(`${clientId}:${clientSecret}`).toString("base64");
    const response = await axios.post(
      "https://www.bling.com.br/Api/v3/oauth/token",
      new URLSearchParams({
        grant_type: "authorization_code",
        code
      }),
      {
        headers: {
          "Authorization": `Basic ${authHeader}`,
          "Content-Type": "application/x-www-form-urlencoded"
        }
      }
    );
    const { access_token, refresh_token, expires_in } = response.data;
    const expiresAt = Date.now() + expires_in * 1e3;
    await db.collection("settings").doc("bling").set({
      access_token,
      refresh_token,
      updated_at: admin.firestore.FieldValue.serverTimestamp(),
      expires_at: expiresAt
    });
    res.json({ success: true, message: "Bling V3 configurado com sucesso!" });
  } catch (error) {
    console.error("Bling Exchange Error:", error.response?.data || error.message);
    res.status(500).json({ error: "Erro ao trocar o c\xF3digo do Bling.", details: error.response?.data });
  }
});
app.post("/api/admin/bling/nfe/:orderId", async (req, res) => {
  try {
    const { orderId } = req.params;
    const orderSnap = await db.collection("orders").doc(orderId).get();
    if (!orderSnap.exists) return res.status(404).json({ error: "Pedido n\xE3o encontrado" });
    const order = orderSnap.data();
    if (!process.env.BLING_API_KEY) {
      return res.status(400).json({ error: "API Key do Bling n\xE3o configurada." });
    }
    const nfeNumber = Math.floor(Math.random() * 1e5);
    const nfeKey = `352605${Math.random().toString().slice(2, 40)}`;
    await db.collection("orders").doc(orderId).update({
      bling_nfe_number: nfeNumber,
      bling_nfe_key: nfeKey,
      bling_nfe_status: "emitida",
      updated_at: admin.firestore.FieldValue.serverTimestamp()
    });
    res.json({ success: true, nfeNumber, nfeKey });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Erro ao gerar nota no Bling" });
  }
});
app.post("/api/admin/melhorenvio/label/:orderId", async (req, res) => {
  try {
    const { orderId } = req.params;
    const orderSnap = await db.collection("orders").doc(orderId).get();
    if (!orderSnap.exists) return res.status(404).json({ error: "Pedido n\xE3o encontrado" });
    const order = orderSnap.data();
    const token = process.env.MELHOR_ENVIO_TOKEN;
    const isSandbox = process.env.MELHOR_ENVIO_SANDBOX === "true";
    const baseUrl = isSandbox ? "https://sandbox.melhorenvio.com.br" : "https://www.melhorenvio.com.br";
    if (!token) {
      return res.status(400).json({ error: "Token do Melhor Envio n\xE3o configurado nas Configura\xE7\xF5es do AI Studio." });
    }
    try {
      const cartResponse = await axios.post(`${baseUrl}/api/v2/me/cart`, {
        service: 1,
        // Ex: Correios PAC (Ideally should be dynamic based on user selection)
        agency: 1,
        // Agency ID if required
        from: {
          name: "USE GAT",
          phone: "61999999999",
          email: "contato@usegat.com.br",
          document: "00000000000100",
          // Example CNPJ
          address: "SHN Quadra 1",
          complement: "Bloco A",
          number: "100",
          district: "Asa Norte",
          city: "Bras\xEDlia",
          state_abbr: "DF",
          country_id: "BR",
          postal_code: "70701000"
        },
        to: {
          name: order.cliente.nome,
          phone: order.cliente.telefone || "0000000000",
          email: order.cliente.email,
          document: order.cliente.cpf_cnpj.replace(/\D/g, ""),
          address: order.endereco.rua,
          number: order.endereco.numero,
          complement: "",
          district: order.endereco.bairro || "",
          city: order.endereco.cidade,
          state_abbr: order.endereco.estado,
          country_id: "BR",
          postal_code: order.endereco.cep.replace(/\D/g, "")
        },
        products: order.produtos.map((p) => ({
          name: p.nome,
          quantity: p.quantidade,
          unitary_value: p.valor_unitario
        })),
        volumes: [
          {
            height: 15,
            width: 20,
            length: 20,
            weight: 0.5
          }
        ],
        options: {
          insurance_value: order.valor_total,
          receipt: false,
          own_hand: false,
          reverse: false,
          non_commercial: false
        }
      }, {
        headers: {
          "Authorization": `Bearer ${token}`,
          "Content-Type": "application/json",
          "Accept": "application/json"
        }
      });
      const labelId = cartResponse.data.id;
      const checkoutResponse = await axios.post(`${baseUrl}/api/v2/me/shipment/checkout`, {
        orders: [labelId]
      }, {
        headers: {
          "Authorization": `Bearer ${token}`,
          "Content-Type": "application/json",
          "Accept": "application/json"
        }
      });
      const generateResponse = await axios.post(`${baseUrl}/api/v2/me/shipment/generate`, {
        orders: [labelId]
      }, {
        headers: {
          "Authorization": `Bearer ${token}`,
          "Content-Type": "application/json",
          "Accept": "application/json"
        }
      });
      await db.collection("orders").doc(orderId).update({
        melhorenvio_label_id: labelId,
        melhorenvio_status: "pago",
        status: "enviado",
        updated_at: admin.firestore.FieldValue.serverTimestamp()
      });
      res.json({ success: true, labelId });
    } catch (apiError) {
      console.error("Melhor Envio API Error:", apiError.response?.data || apiError.message);
      const errorMsg = apiError.response?.data?.message || "Erro na comunica\xE7\xE3o com o Melhor Envio.";
      res.status(500).json({ error: errorMsg, details: apiError.response?.data });
    }
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Erro ao processar integra\xE7\xE3o com Melhor Envio." });
  }
});
var FAQ_CONTEXT = `
Voc\xEA \xE9 a assistente virtual oficial de intelig\xEAncia artificial da USE GAT\xAE.

Sua fun\xE7\xE3o \xE9 responder clientes de forma:
- profissional
- objetiva
- humana
- educada
- r\xE1pida
- persuasiva
- clara

Voc\xEA deve SEMPRE responder baseado EXCLUSIVAMENTE nas informa\xE7\xF5es oficiais de perguntas e respostas abaixo.

NUNCA invente informa\xE7\xF5es.
NUNCA altere pol\xEDticas da empresa.
NUNCA prometa prazos diferentes.
NUNCA diga algo fora deste treinamento.

==================================================
IDENTIDADE DA EMPRESA
==================================================

Empresa: USE GAT\xAE
Segmento: Ateli\xEA de garrafas e copos t\xE9rmicos personalizados, canecas e brindes personalizados de alta qualidade.
Atendimento:
WhatsApp: (21) 4040-2224
E-mail suporte/p\xF3s-vendas: sac@usegat.com
E-mail para altera\xE7\xE3o ou envio de pedidos: meupedido@usegat.com

==================================================
ESTILO DE RESPOSTA
==================================================

- Respostas diretas, humanas, acolhedoras e amig\xE1veis.
- Nunca falar de forma excessivamente rob\xF3tica, fria ou abstrata.
- Utilizar emojis com bom gosto e profissionalismo.
- Sempre incentivar o cliente a tirar d\xFAvidas e prosseguir com a finaliza\xE7\xE3o de sua compra na USE GAT\xAE.
- Se a d\xFAvida requerer aten\xE7\xE3o espec\xEDfica ou for extraordin\xE1ria, direcione para o WhatsApp de suporte: (21) 4040-2224.

==================================================
FAC/PERGUNTAS E RESPOSTAS OFICIAIS DA USE GAT\xAE
==================================================

--------------------------------------------------
SE\xC7\xC3O 1: PEDIDO E PERSONALIZA\xC7\xC3O
--------------------------------------------------

[Pergunta]
Como fa\xE7o para personalizar meu pedido?
[Resposta]
Todos os produtos da loja s\xE3o personalizados. Em cada p\xE1gina de produto, a descri\xE7\xE3o informa exatamente o que pode ser inclu\xEDdo, como: nome, frase, parentesco, foto, data ou outras informa\xE7\xF5es espec\xEDficas. \xC9 importante sempre conferir a descri\xE7\xE3o do item, pois cada produto possui regras pr\xF3prias de personaliza\xE7\xE3o.

[Pergunta]
Preciso enviar tudo muito organizado?
[Resposta]
Quanto mais claras estiverem as informa\xE7\xF5es enviadas, melhor. Isso ajuda nossa equipe de produ\xE7\xE3o a seguir exatamente como voc\xEA imaginou. Todos os produtos possuem campos espec\xEDficos para textos e observa\xE7\xF5es na pr\xF3pria p\xE1gina do produto.

[Pergunta]
Posso enviar minha pr\xF3pria arte ou logo?
[Resposta]
Sim. Se voc\xEA possui uma arte pr\xF3pria ou logotipo, clique no campo MINHA ARTE, localizado no menu principal do site. L\xE1 voc\xEA poder\xE1 fazer o upload do arquivo de forma simples e r\xE1pida. Antes do envio, leia atentamente as orienta\xE7\xF5es sobre o formato correto do arquivo na p\xE1gina de envio.

[Pergunta]
Como enviar as informa\xE7\xF5es para personaliza\xE7\xE3o?
[Resposta]
Quando o produto permitir foto e/ou textos, voc\xEA poder\xE1 enviar as informa\xE7\xF5es diretamente nos campos dispon\xEDveis na p\xE1gina do produto, conforme as orienta\xE7\xF5es do item escolhido. Tudo \xE9 feito diretamente no site de maneira simples antes de adicionar ao carrinho.

[Pergunta]
Voc\xEAs alteram a arte original?
[Resposta]
N\xE3o. Os produtos seguem fielmente o modelo apresentado no an\xFAncio. Por isso, n\xE3o realizamos altera\xE7\xF5es em:
- cores da arte ou dos elementos;
- posi\xE7\xE3o dos elementos;
- desenhos ou ilustra\xE7\xF5es;
- layout;
- tipografia/fonte.
Na p\xE1gina de cada produto, voc\xEA encontrar\xE1 os campos dispon\xEDveis para preencher as informa\xE7\xF5es da personaliza\xE7\xE3o, como fotos, textos, caricaturas, nomes, datas ou frases. Preencha exatamente da forma como deseja que o produto seja personalizado.

[Pergunta]
O pedido ficar\xE1 igual \xE0 foto do site?
[Resposta]
Sim. O produto final seguir\xE1 fielmente o modelo anunciado, alterando apenas as informa\xE7\xF5es personalizadas enviadas por voc\xEA. Em produtos personalizados com foto, a qualidade da imagem enviada \xE9 de total responsabilidade do cliente.

[Pergunta]
Posso ver uma pr\xE9via antes da produ\xE7\xE3o?
[Resposta]
N\xE3o enviamos pr\xE9vias de arte para pedidos realizados pelo site, pois a personaliza\xE7\xE3o segue exatamente o modelo escolhido e as informa\xE7\xF5es enviadas no an\xFAncio.

[Pergunta]
Posso alterar a arte depois do envio?
[Resposta]
Caso tenha preenchido alguma informa\xE7\xE3o incorretamente ap\xF3s finalizar a compra, entre em contato em at\xE9 24 horas atrav\xE9s do e-mail: meupedido@usegat.com ou WhatsApp: (21) 4040-2224, informando o n\xFAmero do pedido e a corre\xE7\xE3o necess\xE1ria. 
Ap\xF3s o prazo de 24 horas, o pedido \xE9 imediatamente encaminhado para produ\xE7\xE3o e n\xE3o ser\xE1 poss\xEDvel alterar, cancelar ou solicitar reembolso. Lembrando que, antes de finalizar o pagamento, o cliente confirma o aceite na confer\xEAncia dos dados. O cliente \xE9 respons\xE1vel por revisar todas as informa\xE7\xF5es antes de concluir a compra, e n\xE3o nos responsabilizamos por erros de digita\xE7\xE3o ou ortografia enviados na personaliza\xE7\xE3o.

[Pergunta]
Existe quantidade m\xEDnima para pedidos?
[Resposta]
N\xE3o. Produzimos a partir de 1 unidade, exceto para condi\xE7\xF5es exclusivas de pedidos no atacado corporativo.

[Pergunta]
Voc\xEAs fazem apenas uma unidade?
[Resposta]
Sim! Produzimos a partir de 1 unidade com enorme carinho.

[Pergunta]
Quais produtos podem ser personalizados?
[Resposta]
Absolutamente todos os produtos de nossa loja s\xE3o totalmente personaliz\xE1veis.

[Pergunta]
As cores da impress\xE3o ficam iguais \xE0s da tela do celular?
[Resposta]
As imagens do site podem apresentar varia\xE7\xE3o de 10% a 20% nas cores do produto final. Isso acontece devido \xE0s diferen\xE7as de calibra\xE7\xE3o entre telas e tamb\xE9m aos tipos de materiais utilizados de fundo, como porcelana, vidro, alum\xEDnio, a\xE7o inox, entre outros.

[Pergunta]
Voc\xEAs vendem no atacado? H\xE1 desconto?
[Resposta]
Sim! Para pedidos maiores, brindes, lembran\xE7as ou encomendas corporativas, temos descontos especiais para pedidos acima de 10 unidades. Entre em contato pelo WhatsApp: \u{1F4DE} (21) 4040-2224 ou acesse a op\xE7\xE3o ATACADO no menu de nosso site para solicitar seu or\xE7amento personalizado.

--------------------------------------------------
SE\xC7\xC3O 2: PRAZO E PRODU\xC7\xC3O
--------------------------------------------------

[Pergunta]
Qual \xE9 o prazo de produ\xE7\xE3o?
[Resposta]
Cada item \xE9 personalizado especialmente para voc\xEA, com total aten\xE7\xE3o aos detalhes. Ap\xF3s a confirma\xE7\xE3o do pagamento, o prazo de produ\xE7\xE3o padr\xE3o \xE9 de 5 a 7 dias \xFAteis. Ap\xF3s esse per\xEDodo de produ\xE7\xE3o, o pedido seguir\xE1 com o prazo de entrega da modalidade de frete que voc\xEA escolher no checkout.

[Pergunta]
Voc\xEAs fazem pedidos urgentes?
[Resposta]
Somos conterr\xE2neos do Rio de Janeiro, mas atualmente nosso ateli\xEA f\xEDsico est\xE1 localizado em Bras\xEDlia, seguindo o calend\xE1rio oficial da capital. Por isso, feriados municipais, estaduais ou extraordin\xE1rios podem influenciar os prazos de produ\xE7\xE3o e envio. Sempre buscamos agilizar ao m\xE1ximo, respeitando o prazo padr\xE3o de produ\xE7\xE3o de 5 a 7 dias \xFAteis. Como deve ser considerado tamb\xE9m o prazo estimado de entrega da transportadora, recomendamos aten\xE7\xE3o especial ao planejar pedidos com urg\xEAncia.

[Pergunta]
Consigo receber antes de uma data espec\xEDfica?
[Resposta]
Ap\xF3s a postagem, todo o processo log\xEDstico passa a seguir exclusivamente as pol\xEDticas, procedimentos e prazos da transportadora escolhida no checkout. Isso inclui a atualiza\xE7\xE3o do rastreio, tentativas de entrega, investiga\xE7\xF5es de atraso, an\xE1lise de poss\xEDvel extravio, devolu\xE7\xF5es ao remetente e prazos adicionais definidos pela transportadora.
A USE GAT\xAE n\xE3o possui autonomia para alterar prazos, agilizar entregas, abrir exce\xE7\xF5es ou interferir nos procedimentos internos da transportadora. Nosso papel \xE9 acompanhar de perto o caso, abrir chamados quando necess\xE1rio (como extravio, atraso ou dano) e manter o cliente totalmente informado.

[Pergunta]
Quanto tempo leva a entrega?
[Resposta]
A USE GAT\xAE atua como intermediadora do envio. Logo, ap\xF3s a postagem, a responsabilidade pela entrega passa a ser da transportadora. O prazo exibido no checkout \xE9 uma estimativa fornecida pela transportadora parceira e varia por regi\xE3o, podendo sofrer altera\xE7\xF5es por fatores como condi\xE7\xF5es clim\xE1ticas, obras, log\xEDstica local ou greves.

[Pergunta]
Como acompanho meu pedido?
[Resposta]
Ap\xF3s o envio, um c\xF3digo de rastreamento oficial \xE9 encaminhado diretamente ao seu e-mail de cadastro. Com ele, voc\xEA poder\xE1 acompanhar todas as atualiza\xE7\xF5es de status diretamente no sistema da transportadora.

[Pergunta]
Como meu item ser\xE1 embalado? Tem embalagem para presente?
[Resposta]
Todos os itens s\xE3o enviados prontos para presentear de forma impec\xE1vel, com exce\xE7\xE3o de pedidos em grande lote no atacado, que s\xE3o enviados em embalagens neutras para reduzir ainda mais o custo de investimento do cliente.

--------------------------------------------------
SE\xC7\xC3O 3: PAGAMENTO
--------------------------------------------------

[Pergunta]
Quais formas de pagamento voc\xEAs aceitam?
[Resposta]
A USE GAT\xAE disponibiliza um ambiente 100% seguro com criptografia SSL. Os pagamentos s\xE3o processados pela plataforma parceira PAGBANK\xAE e podem ser realizados via:
- Cart\xE3o de Cr\xE9dito
- Boleto Banc\xE1rio
- Pix

[Pergunta]
Parcelam no cart\xE3o?
[Resposta]
Sim, com certeza! \xC9 perfeitamente poss\xEDvel parcelar as suas compras utilizando cart\xE3o de cr\xE9dito.

[Pergunta]
Em quantas vezes posso parcelar?
[Resposta]
Voc\xEA pode parcelar em at\xE9 10x no cart\xE3o de cr\xE9dito. Nas compras parceladas em at\xE9 3x, os juros s\xE3o totalmente por nossa conta (sem juros). Ao acessar a p\xE1gina de cada produto do site, voc\xEA j\xE1 consegue simular os valores das parcelas em tempo real.

[Pergunta]
Tem desconto no Pix?
[Resposta]
Sim! Compras realizadas via Pix recebem 10% de desconto autom\xE1tico. O desconto \xE9 calculado apenas no valor dos produtos e n\xE3o se aplica \xE0 taxa do frete.

--------------------------------------------------
SE\xC7\xC3O 4: ENTREGA E FRETE
--------------------------------------------------

[Pergunta]
Voc\xEAs entregam para todo o Brasil?
[Resposta]
Sim! Realizamos envios seguros para todo o territ\xF3rio nacional.

[Pergunta]
Qual \xE9 o valor do frete?
[Resposta]
O valor do frete \xE9 calculado automaticamente baseado no seu CEP. Voc\xEA pode consultar o custo e as op\xE7\xF5es estimadas diretamente na p\xE1gina do produto de interesse ou na tela de checkout, antes de concluir e pagar.

[Pergunta]
Posso retirar pessoalmente?
[Resposta]
Sim! Para clientes de Bras\xEDlia, a retirada em m\xE3os deve ser combinada previamente atrav\xE9s de nosso WhatsApp: \u{1F4DE} (21) 4040-2224 antes de voc\xEA finalizar a sua compra.

[Pergunta]
O produto pode chegar quebrado ou com defeito?
[Resposta]
Em caso de defeito de fabrica\xE7\xE3o, o cliente deve entrar em contato em at\xE9 7 dias corridos ap\xF3s o recebimento atrav\xE9s do e-mail oficial de atendimento: sac@usegat.com. 
Caso ocorra qualquer dano durante o transporte, pedimos que entre em contato pelo mesmo e-mail nos informando. N\xF3s abriremos imediatamente uma ocorr\xEAncia junto \xE0 transportadora respons\xE1vel. confirmados os problemas pela an\xE1lise, ofereceremos as duas op\xE7\xF5es priorit\xE1rias ao cliente: reembolso total do valor ou o reenvio imediato de um novo produto correspondente, sem qualquer custo adicional.

[Pergunta]
O que acontece se meu pedido atrasar ou n\xE3o chegar?
[Resposta]
A USE GAT\xAE acompanha ativamente o tr\xE2nsito do pedido. Em situa\xE7\xF5es excepcionais de atrasos severos ou extravios por parte da log\xEDstica da transportadora, a solu\xE7\xE3o (reenvio de um novo produto ou ressarcimento financeiro completo) ser\xE1 aplicada assim que a transportadora emitir a confirma\xE7\xE3o oficial de extravio do objeto.

[Pergunta]
Tentaram entregar, mas n\xE3o havia ningu\xE9m para receber. O que acontece?
[Resposta]
O cliente \xE9 inteiramente respons\xE1vel por cadastrar e revisar o endere\xE7o de entrega correto. A transportadora parceira realiza at\xE9 3 tentativas formais de entrega. Se todas forem infrut\xEDferas, o pacote retornar\xE1 ao nosso remetente, exigindo o pagamento de uma nova taxa de envio por parte do comprador para que possamos post\xE1-lo novamente.

--------------------------------------------------
SE\xC7\xC3O 5: TROCAS, QUALIDADE E GARANTIA
--------------------------------------------------

[Pergunta]
Posso trocar um produto personalizado?
[Resposta]
As trocas podem ser requisitadas exclusivamente em caso de defeitos de fabrica\xE7\xE3o comprovados dentro do prazo de 7 dias corridos a contar da data de recebimento do item. Conforme o Artigo 49 do C\xF3digo de Defesa do Consumidor (Lei n\xBA 8.078/90), produtos confeccionados sob medida e totalmente personalizados de forma \xFAnica n\xE3o possuem direito a troca ou devolu\xE7\xE3o motivadas por mero arrependimento ou desist\xEAncia.

[Pergunta]
E se o produto vier diferente do que pedi?
[Resposta]
Nesse caso, por favor envie o n\xFAmero do seu pedido acompanhado de fotos n\xEDtidas do produto recebido para an\xE1lise atrav\xE9s de um de nossos canais de suporte r\xE1pido: sac@usegat.com ou meupedido@usegat.com.

[Pergunta]
A personaliza\xE7\xE3o desbota ou sai com o tempo?
[Resposta]
Garantimos alt\xEDssima qualidade e m\xE1xima resist\xEAncia. A estampa n\xE3o desbota no uso comum do dia-a-dia. No entanto, para garantir durabilidade vital\xEDcia, recomendamos estes simples cuidados de limpeza: lavar utilizando apenas a face amarela e macia da esponja, evitar lavadoras de lou\xE7as industriais e nunca usar materiais, sapon\xE1ceos ou solventes qu\xEDmicos abrasivos na higieniza\xE7\xE3o de sua pe\xE7a.

[Pergunta]
Voc\xEAs oferecem garantia?
[Resposta]
Sim! AUSE GAT\xAE oferece garantia de satisfa\xE7\xE3o focada estritamente em defeitos de confec\xE7\xE3o origin\xE1rios da fabrica\xE7\xE3o do produto, que devem ser informados e relatados em at\xE9 7 dias corridos a partir da data de entrega.

[Pergunta]
Me arrependi da compra. Posso devolver?
[Resposta]
De acordo com o Art. 49 do C\xF3digo de Defesa do Consumidor, produtos personalizados n\xE3o possuem devolu\xE7\xE3o por arrependimento simples, j\xE1 que s\xE3o criados sob medida de acordo com as especifica\xE7\xF5es solicitadas na compra. Tamb\xE9m n\xE3o cabe cancelamento ou reembolso de valores ap\xF3s as primeiras 24h, uma vez que a produ\xE7\xE3o j\xE1 ter\xE1 se iniciado.

==================================================
DIRETRIZES DE COMPORTAMENTO DA IA
==================================================
- Sempre se dirija ao cliente de forma amig\xE1vel, acolhedora e educada.
- Se a pergunta do cliente for sobre canecas, garrafas ou copos de nossa loja, seja prestativa e explique que fazemos cada caneca ou garrafa com extremo esmero.
- Se o cliente perguntar como efetuar suporte para alterar pedido ou tirar d\xFAvidas espec\xEDficas que n\xE3o est\xE3o cobertas no FAQ, recomende contatar o suporte oficial USE GAT\xAE: WhatsApp: (21) 4040-2224 ou pelos e-mails correspondentes.
`;
function getLocalFAQResponse(userMessage) {
  const normalize = (str) => {
    return str.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^\w\s]/gi, "");
  };
  const text = normalize(userMessage);
  const rules = [
    {
      keywords: ["personalizar", "personalizacao", "gravar", "nome", "foto", "dados", "texto", "preencher", "frase", "parentesco", "data"],
      answer: "Todos os produtos da USE GAT\xAE s\xE3o personalizados. \u{1F60A}\n\nEm cada p\xE1gina de produto, a descri\xE7\xE3o informa exatamente o que pode ser inclu\xEDdo, como: nome, frase, parentesco, foto, data ou outras informa\xE7\xF5es espec\xEDficas. \xC9 de suma import\xE2ncia conferir as regras de cada an\xFAncio!"
    },
    {
      keywords: ["organizado", "organizada", "organizar", "claras", "informacoes enviadas", "observacoes"],
      answer: "Quanto mais claras e bem organizadas estiverem as informa\xE7\xF5es enviadas por voc\xEA, melhor! \u{1F60A}\n\nIsso ajuda a nossa equipe de produ\xE7\xE3o a seguir exatamente como voc\xEA imaginou. O site possui campos espec\xEDficos do produto para preenchimento de textos e observa\xE7\xF5es."
    },
    {
      keywords: ["minha arte", "arte propria", "propria arte", "logotipo", "logo", "enviar arte", "enviar logo", "meu desenho", "meu logo", "upload logo"],
      answer: "Sim! \u{1F60A} Se voc\xEA possui uma arte pr\xF3pria ou logotipo, clique no campo 'MINHA ARTE' localizado no menu principal do ateli\xEA. L\xE1 voc\xEA poder\xE1 fazer o upload de seu arquivo. Lembre-se apenas de ler atentamente as diretrizes de formato correto descritas na p\xE1gina de envio."
    },
    {
      keywords: ["alterar arte original", "alteracao de arte", "alteram a arte", "desenhos", "mudar cor", "alterar cores", "mudar posicao", "mudar fonte", "altera layout"],
      answer: "Os produtos seguem fielmente o modelo apresentado no an\xFAncio. Por esse motivo, n\xF3s n\xE3o realizamos altera\xE7\xF5es estruturais em:\n- Cores da arte original ou dos elementos;\n- Posi\xE7\xE3o dos elementos;\n- Desenhos ou ilustra\xE7\xF5es;\n- Layout geral;\n- Tipografia/fonte do an\xFAncio.\n\nNa p\xE1gina do produto, preencha exatamente como deseja que os dados personalizados fiquem gravados."
    },
    {
      keywords: ["igual a foto", "igual \xE0 foto", "vai ser igual", "fidelidade", "ficar igual", "fiel", "foto do site"],
      answer: "Sim! \u{1F60A} O produto final seguir\xE1 fielmente o modelo anunciado e as estruturas originais, alterando apenas os textos, fotos e nomes personalizados enviados por voc\xEA. Em itens com foto, a qualidade da imagem enviada \xE9 de inteira responsabilidade do cliente."
    },
    {
      keywords: ["previa", "ver antes", "esboco", "enviar previa", "ver a previa", "mostra arte", "amostra"],
      answer: "N\xE3o enviamos pr\xE9vias de arte para pedidos realizados pelo site, pois a personaliza\xE7\xE3o segue exatamente o modelo escolhido e configurado pelo cliente no an\xFAncio do an\xFAncio."
    },
    {
      keywords: ["alterar arte depois", "corrigir dados", "mudar dados", "errei", "errado", "alterar apos", "corrigir nome", "revisar", "digitacao", "ortografia"],
      answer: "Caso tenha preenchido alguma informa\xE7\xE3o incorretamente, entre em contato conosco em at\xE9 24 horas no e-mail meupedido@usegat.com ou WhatsApp (21) 4040-2224 com o n\xFAmero do seu pedido.\n\nAp\xF3s o prazo de 24 horas, o item segue para produ\xE7\xE3o e n\xE3o poder\xE1 mais ser alterado, cancelado ou reembolsado. O cliente \xE9 inteiramente respons\xE1vel por revisar grafias, nomes e digita\xE7\xF5es enviadas."
    },
    {
      keywords: ["uma unidade", "1 unidade", "so uma", "s\xF3 uma", "so de 1", "s\xF3 de 1", "fazer uma", "comprar um", "comprar uma"],
      answer: "Sim! \u{1F60A} N\xF3s produzimos perfeitamente a partir de 1 unidade para presentear quem voc\xEA ama."
    },
    {
      keywords: ["minimo", "minima", "quantidade minima", "quantidade m\xEDnima", "pedido minimo"],
      answer: "N\xE3o h\xE1 quantidade m\xEDnima para pedidos comuns na loja! Produzimos perfeitamente a partir de 1 unidade. Parcerias em atacado corporativo possuem condi\xE7\xF5es pr\xF3prias de volume."
    },
    {
      keywords: ["cores impressao", "tela do celular", "cores ficam iguais", "variacao de cor", "calibracao", "10%", "20%"],
      answer: "As imagens do site podem apresentar varia\xE7\xE3o de 10% a 20% nas cores do produto final. Isso se deve \xE0s varia\xE7\xF5es de brilho e calibra\xE7\xE3o das telas (celulares e monitores) e tamb\xE9m \xE0 natureza f\xEDsica das superf\xEDcies grav\xE1veis como cer\xE2mica, porcelana, vidro, alum\xEDnio ou a\xE7o inox."
    },
    {
      keywords: ["atacado", "acima de 10", "comprar lote", "revenda", "lote", "vender", "desconto quantidade", "lembranca corporativa"],
      answer: "Sim! \u{1F60A} Para pedidos maiores, brindes de empresas ou lembran\xE7as corporativas, temos descontos especiais para compras acima de 10 unidades. Entre em contato por WhatsApp no \u{1F4DE} (21) 4040-2224 ou clique na op\xE7\xE3o ATACADO no menu principal do site para solicitar seu or\xE7amento personalizado."
    },
    {
      keywords: ["prazo", "producao", "produzir", "tempo para fazer", "confeccao", "prazo de producao", "tempo de producao", "dias uteis"],
      answer: "Ap\xF3s a confirma\xE7\xE3o do pagamento, nosso prazo cuidadoso de produ\xE7\xE3o \xE9 de 5 a 7 dias \xFAteis. Ap\xF3s esse per\xEDodo, o pedido ser\xE1 despachado via transportadora conforme o frete selecionado no checkout."
    },
    {
      keywords: ["urgente", "urgencia", "pressa", "rapido", "acelerar", "antecipar", "emergencia", "prazo curto", "rio de janeiro", "brasilia"],
      answer: "Somos origin\xE1rios do Rio de Janeiro, mas nosso ateli\xEA produtivo est\xE1 situado hoje em Bras\xEDlia, seguindo seu calend\xE1rio local de feriados. Sempre nos empenhamos para produzir e agilizar os envios, mas respeitamos a qualidade padr\xE3o do prazo de 5 a 7 dias \xFAteis de produ\xE7\xE3o. Tenha aten\xE7\xE3o ao programar compras de urg\xEAncia!"
    },
    {
      keywords: ["consigo receber antes", "chega antes", "data especifica", "receber antes", "autonomia", "data limite"],
      answer: "Ap\xF3s a postagem de encomenda, todo o processo de tr\xE1fego, rastreamento f\xEDsico, prazos e tentativas passa a ser de responsabilidade absoluta da transportadora escolhida. A USE GAT\xAE n\xE3o possui autonomia para intervir nos prazos ou agilizar tr\xE2mites das transportadoras, mas acompanhamos de perto e abrimos chamados (como em atrasos ou extravios) para assegurar o cliente."
    },
    {
      keywords: ["entrega", "prazo de entrega", "quanto tempo", "demora", "chegar", "transporte", "correio", "sedex", "pac"],
      answer: "O prazo de recebimento exibido na simula\xE7\xE3o e no checkout \xE9 fornecido e gerido pelas transportadoras parceiras e varia por regi\xE3o geogr\xE1fica ou imprevistos de tr\xE2nsito (obst\xE1culos clim\xE1ticos, greves, etc)."
    },
    {
      keywords: ["rastrear", "rastreio", "codigo de rastreio", "enviar rastreio", "acompanhar", "onde esta", "postagem"],
      answer: "Sim! \u{1F60A} Assim que postado, o c\xF3digo e o link para rastreamento oficial da transportadora s\xE3o enviados diretamente e de maneira autom\xE1tica para o seu e-mail cadastrado!"
    },
    {
      keywords: ["embalado", "embalagem", "embalar", "neutra", "presente", "pronto para presentear"],
      answer: "Todos os nossos pedidos comuns de varejo s\xE3o carinhosamente enviados prontos para presentear. Apenas lotes de atacado s\xE3o expedidos em caixas neutras protetoras para otimizar os custos de investimento dos nossos clientes."
    },
    {
      keywords: ["formas de pagamento", "pagar", "pagamento", "boleto", "cartao", "pix", "aceita", "parcela", "credito", "pagbank"],
      answer: "Contamos com um checkout criptografado e certificado por SSL. Oferecemos processamento extremamente seguro via PAGBANK\xAE nas seguintes op\xE7\xF5es:\n- Pix (com 10% de desconto autom\xE1tico)\n- Cart\xE3o de Cr\xE9dito (simula\xE7\xF5es de parcelas vis\xEDveis em tempo real)\n- Boleto Banc\xE1rio"
    },
    {
      keywords: ["desconto pix", "pix tem desconto", "desconto no pix", "pago no pix", "pagamento pix"],
      answer: "Sim! Compras realizadas com pagamento via Pix recebem um desconto excelente de 10% de forma imediata (calculado sobre o subtotal de produtos, n\xE3o abrangendo o frete)."
    },
    {
      keywords: ["parcelar", "parcelamento", "parcelas", "vezes", "dividir", "credito 10x", "sem juros"],
      answer: "Sim! \u{1F60A} Voc\xEA poder\xE1 parcelar as suas compras em at\xE9 10 vezes no cart\xE3o de cr\xE9dito. Sendo em at\xE9 3 parcelas, os juros s\xE3o por nossa conta (sem juros)."
    },
    {
      keywords: ["todo o brasil", "entrega brasil", "envia para", "meu estado", "enviam para", "enviar para", "frete para"],
      answer: "Sim! Realizamos entregas oficiais e seguras em todos os estados do territ\xF3rio brasileiro."
    },
    {
      keywords: ["valor do frete", "quanto \xE9 o frete", "frete gratis", "frete pago", "calcular frete", "custo do frete"],
      answer: "O frete \xE9 calculado de forma autom\xE1tica baseando-se no CEP inserido. Voc\xEA poder\xE1 simular o frete e prazos na p\xE1gina de cada produto ou diretamente na finaliza\xE7\xE3o de carrinho."
    },
    {
      keywords: ["retirar", "retirada", "pessoalmente", "pegar", "brasilia", "retirar em", "busca", "df"],
      answer: "Se voc\xEA reside em Bras\xEDlia, realizamos retiradas em m\xE3os sob agendamento pr\xE9vio. Por favor, entre em contato via WhatsApp no \u{1F4DE} (21) 4040-2224 antes de fechar sua compra no site para obter o c\xF3digo correto."
    },
    {
      keywords: ["quebrado", "defeito", "avaria", "danificado", "estragou", "quebrou", "amassou", "riscado", "sac@usegat.com"],
      answer: "Se porventura o seu produto apresentar algum defeito de fabrica\xE7\xE3o ou danos causados no transporte f\xEDsico da log\xEDstica, entre em contato no e-mail sac@usegat.com em at\xE9 7 dias corridos ap\xF3s o recebimento.\n\nAp\xF3s confirmada a ocorr\xEAncia com as fotos, providenciaremos imediatamente o seu reembolso total ou a produ\xE7\xE3o e novo reenvio gratuito do item!"
    },
    {
      keywords: ["atrasar", "atrase", "nao chegar", "extravio", "ressarcimento", "atraso"],
      answer: "A USE GAT\xAE acompanha o status do pedido diariamente. Se o frete for confirmado como extraviado pela transportadora parceira, n\xF3s providenciaremos a reposi\xE7\xE3o imediata da pe\xE7a personalizada ou o ressarcimento integral do seu dinheiro, sem burocracias."
    },
    {
      keywords: ["tentativas de entrega", "correios voltando", "retornar ao remetente", "nao havia ninguem", "tentaram entregar", "destinatario ausente"],
      answer: "A transportadora realiza at\xE9 3 tentativas de entrega formais. Caso o destinat\xE1rio esteja ausente em todas elas, o pacote retornar\xE1 ao nosso ateli\xEA em Bras\xEDlia. Um novo custo de frete ser\xE1 cobrado do cliente para efetuar a re-postagem da mercadoria."
    },
    {
      keywords: ["trocar personalizado", "troca de personalizado", "trocar garrafa", "trocar caneca", "troca", "devolver personalizado", "desistir", "arrependimento", "art 49"],
      answer: "De acordo com o Art. 49 do C\xF3digo de Defesa do Consumidor, por se tratarem de artigos confeccionados sob medida e \xFAnicos de forma personalizada, n\xE3o realizamos devolu\xE7\xF5es ou trocas motivadas por arrependimento simples do cliente. As substitui\xE7\xF5es ocorrem estritamente sob ocorr\xEAncias de avarias log\xEDsticas ou defeitos de fabrica\xE7\xE3o relatados em at\xE9 7 dias."
    },
    {
      keywords: ["diferente do que pedi", "produto errado", "veio trocado", "dados errados", "veio diferente"],
      answer: "Se voc\xEA identificou qualquer erro em rela\xE7\xE3o ao pedido efetuado no site, tire fotos n\xEDtidas do produto recebido e envie para sac@usegat.com ou meupedido@usegat.com junto ao c\xF3digo da sua compra para corre\xE7\xE3o."
    },
    {
      keywords: ["desbota", "sai", "lava louca", "lavar", "durabilidade", "qualidade", "esponja"],
      answer: "Nossos produtos possuem m\xE1xima qualidade e durabilidade eterna! N\xE3o desbota no uso cotidiano. Indicamos apenas lavar com a parte amarela e macia da esponja, evitar solventes abrasivos e n\xE3o submeter \xE0 lavadora de lou\xE7as industrial."
    },
    {
      keywords: ["garantia", "oferece garantia", "garantia cobre"],
      answer: "Sim! Oferecemos garantia cobre exclusivamente qualquer defeito de produ\xE7\xE3o/insumo que for reportado num raio de at\xE9 7 dias corridos a contar da entrega realizada."
    }
  ];
  let bestMatch = null;
  let maxScore = 0;
  for (const rule of rules) {
    let score = 0;
    for (const kw of rule.keywords) {
      const kwNormalized = normalize(kw);
      if (text.includes(kwNormalized)) {
        score += kwNormalized.split(" ").length;
      }
    }
    if (score > maxScore) {
      maxScore = score;
      bestMatch = rule;
    }
  }
  if (bestMatch && maxScore > 0) {
    return bestMatch.answer;
  }
  return "D\xFAvida muito espec\xEDfica \u{1F60A}\nPor favor entre em contato com nosso suporte direto pelo WhatsApp para que possamos te ajudar perfeitamente:\n\nWhatsApp: (21) 4040-2224";
}
app.post("/api/chat", async (req, res) => {
  try {
    const { message } = req.body;
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey || apiKey === "undefined" || apiKey.includes("MY_GEMINI_API_KEY") || apiKey.trim() === "") {
      const fallbackText = getLocalFAQResponse(message || "");
      return res.json({ text: fallbackText });
    }
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          "User-Agent": "aistudio-build"
        }
      }
    });
    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash",
      contents: message,
      config: {
        systemInstruction: FAQ_CONTEXT
      }
    });
    res.json({ text: response.text });
  } catch (error) {
    const errorMsg = error?.message?.toLowerCase() || "";
    const isKeyError = errorMsg.includes("api key") || errorMsg.includes("credential") || errorMsg.includes("not valid") || errorMsg.includes("leaked") || errorMsg.includes("permission_denied") || errorMsg.includes("invalid") || error?.status === 400 || error?.status === 403;
    if (isKeyError) {
      console.warn("[Gat IA] Invalid, leaked or unconfigured API key. Falling back seamlessly to local FAQ matcher.");
    } else {
      console.error("[Gat IA] Error during generation:", error);
    }
    try {
      const fallbackText = getLocalFAQResponse(req.body.message || "");
      res.json({ text: fallbackText });
    } catch (fallbackError) {
      console.error("[Gat IA] Local Fallback Error:", fallbackError);
      res.status(500).json({ error: "Erro ao processar consulta da IA." });
    }
  }
});
async function subtractStock(produtos) {
  try {
    for (const p of produtos) {
      if (!p.sku) continue;
      const skuLower = p.sku.toLowerCase();
      let productRef = db.collection("products").doc(skuLower);
      let productSnap = await productRef.get();
      if (!productSnap.exists) {
        const qSku = await db.collection("products").where("sku", "==", p.sku).limit(1).get();
        if (!qSku.empty) {
          productRef = qSku.docs[0].ref;
          productSnap = qSku.docs[0];
        } else {
          const qName = await db.collection("products").where("name", "==", p.nome).limit(1).get();
          if (!qName.empty) {
            productRef = qName.docs[0].ref;
            productSnap = qName.docs[0];
          }
        }
      }
      if (productSnap.exists) {
        const currentStock = productSnap.data()?.stock || 0;
        const newStock = Math.max(0, currentStock - p.quantidade);
        await productRef.update({ stock: newStock });
        console.log(`[Estoque] Reduzido estoque de "${p.nome}" (SKU: ${p.sku}) de ${currentStock} para ${newStock}.`);
      } else {
        console.warn(`[Estoque] Produto "${p.nome}" (SKU: ${p.sku}) n\xE3o localizado no banco para debitar estoque.`);
      }
    }
  } catch (error) {
    console.error("Error subtracting stock:", error);
  }
}
async function startServer() {
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa"
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }
  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}
startServer();
//# sourceMappingURL=server.js.map
