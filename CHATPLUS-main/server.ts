import express from 'express';
import cors from 'cors';
import path from 'path';
import Razorpay from 'razorpay';
import crypto from 'crypto';
import dotenv from 'dotenv';

// Load environment variables from .env.local
dotenv.config({ path: '.env.local' });
console.log('[Server] GEMINI_API_KEY loaded:', process.env.GEMINI_API_KEY ? 'YES' : 'NO');

let razorpayClient: Razorpay | null = null;
function getRazorpay() {
  if (!razorpayClient) {
    const keyId = process.env.RAZORPAY_KEY_ID;
    const keySecret = process.env.RAZORPAY_KEY_SECRET;
    if (!keyId || !keySecret) {
      console.warn('RAZORPAY_KEY_ID or RAZORPAY_KEY_SECRET is missing. Payments will not work.');
      return null;
    }
    razorpayClient = new Razorpay({
      key_id: keyId,
      key_secret: keySecret
    });
  }
  return razorpayClient;
}

// In-memory user storage
const users: any[] = [];
const currentUser: any = null; // Simple session simulation for demo

async function startServer() {
  const app = express();
  const PORT = parseInt(process.env.PORT || '3000', 10);

  app.use(cors());
  app.use(express.json());

  // 1. RAZORPAY ORDER CREATION
  app.post("/api/create-order", async (req, res) => {
    const razorpay = getRazorpay();
    if (!razorpay) {
      return res.status(500).json({ error: "Razorpay is not configured on this server." });
    }

    const { planName, price, currency = 'INR' } = req.body;
    
    // Clean price string like '₹199' to numeric 199
    const amount = parseInt(String(price).replace(/[^0-9]/g, '')) * 100; // Razorpay expects paise

    try {
      const options = {
        amount: amount,
        currency: currency,
        receipt: `receipt_${Date.now()}`,
        notes: {
          planName: planName
        }
      };

      const order = await razorpay.orders.create(options);
      res.json({ 
        orderId: order.id, 
        amount: order.amount, 
        currency: order.currency,
        keyId: process.env.RAZORPAY_KEY_ID
      });
    } catch (error: any) {
      console.error('[Razorpay Order Error]', error);
      res.status(500).json({ error: error.message });
    }
  });

  // 1.1 RAZORPAY VERIFICATION
  app.post("/api/verify-payment", async (req, res) => {
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body;
    const key_secret = process.env.RAZORPAY_KEY_SECRET;

    if (!key_secret) {
      return res.status(500).json({ error: "Razorpay secret key missing" });
    }

    const generated_signature = crypto
      .createHmac('sha256', key_secret)
      .update(razorpay_order_id + "|" + razorpay_payment_id)
      .digest('hex');

    if (generated_signature === razorpay_signature) {
      res.json({ status: 'success', message: 'Payment verified successfully' });
    } else {
      res.status(400).json({ status: 'failure', message: 'Invalid signature' });
    }
  });

  // 2. TEST ROUTE
  app.get("/api/health", (req, res) => {
    res.json({ status: "ok", timestamp: new Date().toISOString() });
  });

  // 3. AUTH SYSTEM
  app.post("/api/auth/signup", (req, res) => {
    const { email, password } = req.body;
    
    if (!email || !password) {
      return res.status(400).json({ error: "Email and password are required" });
    }

    const existingUser = users.find(u => u.email === email);
    if (existingUser) {
      return res.status(400).json({ error: "User already exists" });
    }

    const newUser = { 
      id: Date.now(), 
      email, 
      password, 
      credits: 100, 
      history: [] 
    };
    users.push(newUser);
    
    console.log(`[Auth] New user signed up: ${email}`);
    res.json({ message: "Signup successful", user: { id: newUser.id, email: newUser.email, credits: newUser.credits } });
  });

  app.post("/api/auth/login", (req, res) => {
    const { email, password } = req.body;
    
    const user = users.find(u => u.email === email && u.password === password);
    if (!user) {
      return res.status(401).json({ error: "Invalid credentials" });
    }

    console.log(`[Auth] User logged in: ${email}`);
    res.json({ 
      message: "Login successful", 
      user: { 
        id: user.id, 
        email: user.email, 
        credits: user.credits || 100,
        history: user.history || []
      } 
    });
  });

  app.get("/api/auth/me", (req, res) => {
    // In a real app, this would use JWT or sessions. 
    // For this beginner-friendly task, we return a mock state or null.
    res.json({ user: users.length > 0 ? { id: users[0].id, email: users[0].email } : null });
  });

  // 4. CHAT PROXY - Uses Pollinations.ai text API (completely FREE, no key needed)
  app.post("/api/chat", async (req, res) => {
    const { messages, mode } = req.body;
    
    if (!messages || !Array.isArray(messages) || messages.length === 0) {
      return res.status(400).json({ error: "Messages array is required" });
    }

    const systemPrompts = {
      normal: "You are SmartAI Pro, a helpful AI assistant. Answer concisely and clearly.",
      creative: "You are SmartAI Pro, a visionary creative assistant. Use poetic, vivid, and highly imaginative language.",
      expert: "You are SmartAI Pro, an elite technical expert. Provide concise, ultra-accurate, and deeply technical explanations."
    };
    
    const systemPrompt = systemPrompts[(mode as keyof typeof systemPrompts) || 'normal'];
    const lastUserMessage = messages[messages.length - 1];
    const userText = typeof lastUserMessage.content === 'string' 
      ? lastUserMessage.content 
      : lastUserMessage.content?.[0]?.text || '';

    // Build full prompt for Pollinations.ai text API
    const fullPrompt = encodeURIComponent(systemPrompt + '\n\nUser: ' + userText + '\nAssistant:');
    const seed = Math.floor(Math.random() * 999999);
    
    try {
      // Pollinations.ai text API - completely free, no auth needed
      const pollUrl = 'https://text.pollinations.ai/' + fullPrompt + '?seed=' + seed + '&json=true';
      
      console.log('[Chat] Using Pollinations.ai text API for prompt:', userText.substring(0, 50));
      
      const pollResponse = await fetch(pollUrl, {
        headers: { 'Accept': 'application/json' }
      });
      
      if (pollResponse.ok) {
        const pollData = await pollResponse.json();
        if (pollData.text || pollData.response) {
          const text = (pollData.text || pollData.response || '').trim();
          // Clean up common artifacts
          const cleanText = text.replace(/^User:|^Assistant:/gm, '').trim();
          console.log('[Chat] Pollinations response:', cleanText.substring(0, 100));
          return res.json({ success: true, text: cleanText, provider: 'pollinations.ai' });
        }
      }

      // Fallback: try without json=true and read text directly
      const textUrl = 'https://text.pollinations.ai/' + fullPrompt + '?seed=' + seed;
      const textResponse = await fetch(textUrl);
      if (textResponse.ok) {
        const text = await textResponse.text();
        const cleanText = text.replace(/^User:|^Assistant:/gm, '').trim();
        if (cleanText && cleanText.length > 5) {
          console.log('[Chat] Pollinations text response:', cleanText.substring(0, 100));
          return res.json({ success: true, text: cleanText, provider: 'pollinations.ai' });
        }
      }

      throw new Error('Pollinations text API returned empty response');
      
    } catch (error: any) {
      console.error('[Chat Proxy Error]', error.message);
      res.status(500).json({ error: error.message });
    }
  });

  // 5. IMAGE GENERATION PROXY - Uses Pollinations.ai (completely free, no key)
  app.post("/api/generate-image", async (req, res) => {
    const { prompt, aspectRatio, style } = req.body;
    
    if (!prompt) {
      return res.status(400).json({ error: "Prompt is required" });
    }

    try {
      // Pollinations.ai - completely free, no API key needed
      const stylePrefix = style && style !== 'realistic' ? style + ' style, ' : '';
      const finalPrompt = stylePrefix + prompt;
      
      // Map aspect ratio to dimensions
      const dimensions: Record<string, {w: number, h: number}> = {
        '1:1': { w: 1024, h: 1024 },
        '16:9': { w: 1024, h: 576 },
        '9:16': { w: 576, h: 1024 },
        '4:3': { w: 1024, h: 768 }
      };
      
      const dim = dimensions[aspectRatio] || dimensions['1:1'];
      const seed = Math.floor(Math.random() * 100000);
      
      const pollinationUrl = 'https://image.pollinations.ai/prompt/' + encodeURIComponent(finalPrompt) + '?width=' + dim.w + '&height=' + dim.h + '&seed=' + seed + '&nologo=true';
      
      console.log('[ImageGen] Using Pollinations.ai:', pollinationUrl.substring(0, 80) + '...');
      
      // Fetch image from Pollinations
      const imageResponse = await fetch(pollinationUrl);
      
      if (!imageResponse.ok) {
        throw new Error('Pollinations.ai returned ' + imageResponse.status);
      }
      
      const imageBuffer = await imageResponse.arrayBuffer();
      const base64 = Buffer.from(imageBuffer).toString('base64');
      const mimeType = imageResponse.headers.get('content-type') || 'image/png';
      
      return res.json({
        success: true,
        imageData: base64,
        mimeType: mimeType,
        provider: 'pollinations.ai'
      });
      
    } catch (error: any) {
      console.error('[ImageGen Proxy Error]', error);
      res.status(500).json({ error: error.message, details: 'Image generation failed. Please try again.' });
    }
  });

  // 6. ERROR HANDLING
  app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
    console.error(`[Error] ${err.stack}`);
    res.status(500).json({ error: "Internal server error" });
  });

  // 7. VITE MIDDLEWARE INTEGRATION
  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`SmartAI Pro Server running on http://localhost:${PORT}`);
  });
}

startServer().catch(err => {
  console.error("Failed to start server:", err);
});
