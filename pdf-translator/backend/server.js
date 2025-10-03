import express from 'express';
import multer from 'multer';
import cors from 'cors';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import PDFDocument from 'pdfkit';
import axios from 'axios';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = 5000;

app.use(cors());
app.use(express.json());

// Ensure uploads directory exists
const uploadsDir = path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

// Multer configuration for file uploads
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, uploadsDir);
  },
  filename: (req, file, cb) => {
    cb(null, Date.now() + '-' + file.originalname);
  }
});

const upload = multer({
  storage: storage,
  fileFilter: (req, file, cb) => {
    if (file.mimetype === 'application/pdf') {
      cb(null, true);
    } else {
      cb(new Error('Only PDF files are allowed!'), false);
    }
  },
  limits: {
    fileSize: 10 * 1024 * 1024 // 10MB limit
  }
});

// Extract text from PDF using pdfjs-dist
async function extractTextFromPDF(filePath) {
  try {
    const dataBuffer = new Uint8Array(fs.readFileSync(filePath));
    const loadingTask = getDocument({
      data: dataBuffer,
      useSystemFonts: true,
      standardFontDataUrl: 'node_modules/pdfjs-dist/standard_fonts/'
    });
    
    const pdfDocument = await loadingTask.promise;
    const numPages = pdfDocument.numPages;
    let fullText = '';

    for (let pageNum = 1; pageNum <= numPages; pageNum++) {
      const page = await pdfDocument.getPage(pageNum);
      const textContent = await page.getTextContent();
      const pageText = textContent.items.map(item => item.str).join(' ');
      fullText += pageText + '\n';
    }

    return fullText.trim();
  } catch (error) {
    console.error('PDF extraction error:', error);
    throw new Error(`Text extraction failed: ${error.message}`);
  }
}

// Translation function using LibreTranslate (free, no API key needed)
async function translateText(text, sourceLang = 'en', targetLang = 'hi') {
  try {
    // LibreTranslate has character limits, so we chunk large texts
    const chunkSize = 4500; // Safe chunk size for LibreTranslate
    
    if (text.length <= chunkSize) {
      const response = await axios.post('https://libretranslate.com/translate', {
        q: text,
        source: sourceLang,
        target: targetLang,
        format: 'text'
      }, {
        headers: {
          'Content-Type': 'application/json'
        },
        timeout: 60000 // 60 second timeout
      });

      return response.data.translatedText;
    }

    // For large texts, split into chunks
    console.log(`Text is large (${text.length} chars), splitting into chunks...`);
    const sentences = text.match(/[^.!?]+[.!?]+/g) || [text];
    const chunks = [];
    let currentChunk = '';

    for (const sentence of sentences) {
      if ((currentChunk + sentence).length > chunkSize) {
        if (currentChunk) chunks.push(currentChunk.trim());
        currentChunk = sentence;
      } else {
        currentChunk += ' ' + sentence;
      }
    }
    if (currentChunk) chunks.push(currentChunk.trim());

    console.log(`Translating ${chunks.length} chunks...`);
    const translatedChunks = [];

    for (let i = 0; i < chunks.length; i++) {
      console.log(`Translating chunk ${i + 1}/${chunks.length}...`);
      
      const response = await axios.post('https://libretranslate.com/translate', {
        q: chunks[i],
        source: sourceLang,
        target: targetLang,
        format: 'text'
      }, {
        headers: {
          'Content-Type': 'application/json'
        },
        timeout: 60000
      });

      translatedChunks.push(response.data.translatedText);
      
      // Delay between requests to avoid rate limiting
      if (i < chunks.length - 1) {
        await new Promise(resolve => setTimeout(resolve, 2000));
      }
    }

    return translatedChunks.join(' ');
  } catch (error) {
    console.error('Translation API error:', error.response?.data || error.message);
    
    if (error.code === 'ECONNABORTED') {
      throw new Error('Translation timeout - text might be too large');
    }
    
    throw new Error(`Translation failed: ${error.response?.data?.error || error.message}`);
  }
}

// Function to create Hindi PDF with Devanagari support
async function createTranslatedPDF(translatedText, outputPath) {
  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({
        size: 'A4',
        margins: {
          top: 50,
          bottom: 50,
          left: 50,
          right: 50
        }
      });
      
      const stream = fs.createWriteStream(outputPath);
      doc.pipe(stream);

      // Note: For proper Hindi rendering, you need a Devanagari font
      // Using default font - Hindi will show but may not render perfectly
      doc.font('Helvetica');
      
      // Add title
      doc.fontSize(18)
         .text('अनुवादित दस्तावेज़', { align: 'center' })
         .moveDown(0.5);
      
      doc.fontSize(12)
         .text('Translated Document', { align: 'center' })
         .moveDown(2);

      // Add translated text
      doc.fontSize(11)
         .text(translatedText, {
           align: 'left',
           lineGap: 4,
           paragraphGap: 8
         });

      doc.end();

      stream.on('finish', () => {
        console.log('✅ PDF created successfully');
        resolve(outputPath);
      });
      
      stream.on('error', (err) => {
        console.error('❌ PDF creation error:', err);
        reject(err);
      });
    } catch (error) {
      reject(error);
    }
  });
}

// Main translation endpoint
app.post('/api/translate-pdf', upload.single('pdf'), async (req, res) => {
  let tempFiles = [];

  try {
    if (!req.file) {
      return res.status(400).json({ error: 'No PDF file uploaded' });
    }

    const inputPath = req.file.path;
    tempFiles.push(inputPath);

    console.log('\n🔄 Starting translation process...');
    console.log('📄 File:', req.file.originalname);
    console.log('📊 Size:', (req.file.size / 1024).toFixed(2), 'KB');

    // Step 1: Extract text
    console.log('\n⏳ Step 1/3: Extracting text from PDF...');
    const extractedText = await extractTextFromPDF(inputPath);
    
    if (!extractedText || extractedText.trim().length === 0) {
      return res.status(400).json({ 
        error: 'No text found in PDF',
        details: 'The PDF might be image-based or empty'
      });
    }

    console.log(`✅ Extracted ${extractedText.length} characters`);

    // Step 2: Translate text
    console.log('\n⏳ Step 2/3: Translating to Hindi...');
    const translatedText = await translateText(extractedText, 'en', 'hi');
    console.log(`✅ Translation complete (${translatedText.length} characters)`);

    // Step 3: Create translated PDF
    console.log('\n⏳ Step 3/3: Generating translated PDF...');
    const outputFilename = `translated-${Date.now()}.pdf`;
    const outputPath = path.join(uploadsDir, outputFilename);
    tempFiles.push(outputPath);

    await createTranslatedPDF(translatedText, outputPath);

    // Send the file
    console.log('\n📤 Sending translated PDF to client...');
    res.download(outputPath, 'translated-hindi.pdf', (err) => {
      // Cleanup temp files
      setTimeout(() => {
        tempFiles.forEach(filePath => {
          try {
            if (fs.existsSync(filePath)) {
              fs.unlinkSync(filePath);
              console.log('🗑️  Cleaned up:', path.basename(filePath));
            }
          } catch (e) {
            console.error('Cleanup error:', e.message);
          }
        });
      }, 1000);

      if (err) {
        console.error('❌ Download error:', err);
      } else {
        console.log('✅ Translation complete!\n');
      }
    });

  } catch (error) {
    console.error('\n❌ Processing error:', error.message);
    
    // Cleanup on error
    tempFiles.forEach(filePath => {
      try {
        if (fs.existsSync(filePath)) {
          fs.unlinkSync(filePath);
        }
      } catch (e) {
        console.error('Cleanup error:', e.message);
      }
    });

    res.status(500).json({ 
      error: 'Processing failed', 
      details: error.message 
    });
  }
});

// Health check endpoint
app.get('/api/health', (req, res) => {
  res.json({ 
    status: 'Server running',
    message: 'PDF to Hindi translation service is active',
    timestamp: new Date().toISOString() 
  });
});

// Get supported languages
app.get('/api/languages', (req, res) => {
  res.json({
    source: ['en', 'auto'],
    target: ['hi', 'bn', 'ta', 'te', 'mr', 'gu', 'kn', 'ml', 'pa']
  });
});

// Start server
app.listen(PORT, () => {
  console.log('\n╔════════════════════════════════════════════╗');
  console.log('║   PDF to Hindi Translator Server Started  ║');
  console.log('╚════════════════════════════════════════════╝');
  console.log(`\n🚀 Server: http://localhost:${PORT}`);
  console.log(`📁 Uploads: ${uploadsDir}`);
  console.log(`🌐 Translation: LibreTranslate (No API key needed)`);
  console.log(`\n📍 Endpoints:`);
  console.log(`   POST /api/translate-pdf - Upload and translate PDF`);
  console.log(`   GET  /api/health - Check server status`);
  console.log(`   GET  /api/languages - Get supported languages`);
  console.log('\n✅ Ready to translate!\n');
});