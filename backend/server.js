const admin = require('firebase-admin');
const express = require('express');
const cors = require('cors');
const nodemailer = require('nodemailer');
const busboy = require('busboy');
require('dotenv').config();

admin.initializeApp({
  storageBucket: "cb-deliverables.appspot.com"
});

console.log('Local Backend starting... Env check:', {
  hasEmailUser: !!process.env.EMAIL_USER,
  hasTargetEmail: !!process.env.TARGET_EMAIL,
  nodeEnv: process.env.NODE_ENV,
  firebaseConfig: process.env.FIREBASE_CONFIG
});

const app = express();

// Important: allow all origins because this will be an API
app.use(cors({ origin: true }));

/**
 * Authentication Middleware
 */
async function validateFirebaseIdToken(req, res, next) {
  console.log(`[LOCAL AUTH] ${req.method} ${req.url}`);

  const publicFormRoutes = [
    '/api/send-participant-release',
    '/api/send-minor-release',
    '/api/send-location-agreement',
    '/api/send-footage-release-agreement',
    '/api/send-music-agreement',
    '/api/send-travel-booking',
    '/api/send-insert-sheet',
    '/api/get-form-for-countersign',
    '/api/countersign-form'
  ];

  const isPublicFormRoute = publicFormRoutes.some(route => req.path.startsWith(route) || req.url.startsWith(route));

  let idToken;
  if (req.headers.authorization && req.headers.authorization.startsWith('Bearer ')) {
    const rawToken = req.headers.authorization.split('Bearer ')[1];
    if (rawToken && rawToken !== 'null' && rawToken !== 'undefined') {
      idToken = rawToken;
    }
  } else if (req.query && req.query.token && req.query.token !== 'null' && req.query.token !== 'undefined') {
    idToken = req.query.token;
  }

  if (!idToken && isPublicFormRoute) {
    // Guest participant access allowed without login
    return next();
  }

  if (!idToken) {
    console.error('No Firebase ID token was passed as a Bearer token in the Authorization header.');
    res.status(403).json({ success: false, error: 'Unauthorized: No token provided.' });
    return;
  }

  try {
    const decodedIdToken = await admin.auth().verifyIdToken(idToken);
    req.user = decodedIdToken;
    return next();
  } catch (error) {
    if (isPublicFormRoute) {
      console.warn('[LOCAL AUTH] Optional token verify failed on public form, continuing as guest:', error.message);
      return next();
    }
    console.error('Error while verifying Firebase ID token:', error);
    res.status(403).json({ success: false, error: 'Unauthorized: Invalid token.' });
    return;
  }
}

// Apply authentication to all routes
app.use(validateFirebaseIdToken);

/**
 * Helper to parse multipart form data using Busboy.
 */
function parseMultipart(req) {
  return new Promise((resolve, reject) => {
    try {
      const bb = busboy({ headers: req.headers });
      const fields = {};
      let fileBuffer = null;
      let fileName = '';

      bb.on('file', (name, file, info) => {
        fileName = info.filename;
        const chunks = [];
        file.on('data', (data) => chunks.push(data));
        file.on('end', () => {
          fileBuffer = Buffer.concat(chunks);
        });
      });

      bb.on('field', (name, val) => {
        if (fields[name]) {
          if (Array.isArray(fields[name])) {
            fields[name].push(val);
          } else {
            fields[name] = [fields[name], val];
          }
        } else {
          fields[name] = val;
        }
      });

      bb.on('finish', () => {
        resolve({ fields, file: fileBuffer, fileName });
      });

      bb.on('error', (err) => {
        reject(err);
      });

      // Local express doesn't pre-parse rawBody by default, so use req stream.
      if (req.rawBody) {
        bb.end(req.rawBody);
      } else {
        req.pipe(bb);
      }
    } catch (err) {
      reject(err);
    }
  });
}

// Nodemailer config
const transporter = nodemailer.createTransport({
  service: process.env.EMAIL_SERVICE || 'smtp',
  host: process.env.EMAIL_HOST,
  port: process.env.EMAIL_PORT,
  secure: process.env.EMAIL_SECURE === 'true',
  auth: {
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_PASS
  }
});

const { formatDisplayDate } = require('./utils');

// Helper to route form submissions to designated recipients + submitter + producer
function getFormRecipients(formType, submitterEmail, extraEmail) {
  const recipients = new Set();
  if (formType === 'travel_booking') {
    recipients.add('carteb@embassytravel.co.za');
    recipients.add('nombuson@combinedartists.co.za');
  } else {
    // Participant Release, Minor Release, Location Agreement, Footage Agreement, Music Agreement, Insert Sheet, Insert Footage
    recipients.add('release@carteblanche.co.za');
  }
  [submitterEmail, extraEmail].forEach(email => {
    if (email && typeof email === 'string' && email.includes('@')) {
      const normalized = email.toLowerCase().trim();
      if (normalized !== 'rudi@combinedartists.co.za') {
        recipients.add(normalized);
      }
    }
  });
  return Array.from(recipients).join(', ');
}

function getProducerName(req, fields) {
  if (fields && (fields.producerName || fields.producer)) {
    return (fields.producerName || fields.producer).trim();
  }
  if (req && req.user) {
    const fullName = `${req.user.firstName || ''} ${req.user.lastName || ''}`.trim();
    if (fullName) return fullName;
    if (req.user.name) return req.user.name;
    if (req.user.email) return req.user.email;
  }
  if (fields && (fields.submittedByName || fields.submittedByEmail)) {
    return (fields.submittedByName || fields.submittedByEmail).trim();
  }
  return 'Producer';
}

function getFormEmoji(formTitle = '') {
  const lower = formTitle.toLowerCase();
  if (lower.includes('travel')) return '✈️';
  if (lower.includes('minor')) return '🧒';
  if (lower.includes('participant')) return '👤';
  if (lower.includes('location')) return '📍';
  if (lower.includes('footage')) return '🎞️';
  if (lower.includes('music')) return '🎵';
  if (lower.includes('insert')) return '📝';
  return '📋';
}

// Build PDF filename: [CommissionNumber]-[StoryTitle]-[FormTitle]-[YYYY-MM-DD].pdf
function buildPdfFilename(commissionNumber, storyTitle, formTitle) {
  const today = new Date().toISOString().slice(0, 10);
  const safe = str => (str || 'Unknown').replace(/[^a-zA-Z0-9]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
  return `${safe(commissionNumber)}-${safe(storyTitle)}-${safe(formTitle)}-${today}.pdf`;
}

// Build sender display name: [Form Short Name] - Carte Blanche
function buildFromName(formTitle) {
  return `"${formTitle} - Carte Blanche" <${process.env.EMAIL_USER}>`;
}

function buildFormEmailDetails({ formTitle, commissionNumber, storyTitle, producerName }) {
  const comm = commissionNumber || 'N/A';
  const story = storyTitle || 'N/A';
  const prod = producerName || 'N/A';
  const title = formTitle || 'Form Submission';
  const emoji = getFormEmoji(title);

  // Format: [Commission Number] - [Story Title] - [Form Title] - [Producer Name]
  const subject = `${comm} - ${story} - ${title} - ${prod}`;
  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; line-height: 1.6; color: #1e293b; max-width: 600px;">
      <h2 style="color: #008fbe; margin-top: 0; margin-bottom: 16px; font-size: 19px; font-weight: 700;">${emoji ? `${emoji} ` : ''}CARTE BLANCHE &bull; ${title.toUpperCase()}</h2>
      <ul style="margin: 0 0 16px 0; padding-left: 20px; font-size: 15px; line-height: 1.6; color: #1e293b;">
        <li style="margin-bottom: 6px;"><b>Commission Number:</b> ${comm}</li>
        <li style="margin-bottom: 6px;"><b>Story Title:</b> ${story}</li>
        <li style="margin-bottom: 6px;"><b>Producer:</b> ${prod}</li>
      </ul>
      <p style="margin: 0; font-size: 15px; line-height: 1.6; color: #1e293b;">Please find the completed ${title} attached to this email.</p>
    </div>
  `.trim();

  return { subject, html };
}

async function sendCountersignNotification({
  submissionId,
  formType,
  formTitle,
  commissionNumber,
  storyTitle,
  producerName,
  producerEmail,
  contributorName,
  req
}) {
  if (!producerEmail) return;
  const host = (req && (req.get('x-forwarded-host') || req.get('host'))) || 'cb-deliverables.web.app';
  const protocol = (req && req.get('x-forwarded-proto')) || 'https';
  const baseUrl = `${protocol}://${host}`;

  const formPageMap = {
    participant_release: 'participant_release.html',
    minor_release: 'minor_release.html',
    location_agreement: 'location_agreement.html',
    footage_agreement: 'footage_release_agreement.html',
    footage_release_agreement: 'footage_release_agreement.html',
    music_agreement: 'music_agreement.html'
  };

  const formPage = formPageMap[formType] || 'forms_hub.html';
  const countersignUrl = `${baseUrl}/${formPage}?id=${submissionId}&action=countersign`;
  const comm = commissionNumber || 'N/A';
  const story = storyTitle || 'Story';
  const contrib = contributorName || 'Contributor';
  const prod = producerName || 'Producer';

  const subject = `PLEASE SIGN: ${formTitle} - ${comm} - ${story}`;
  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 600px; margin: 0 auto; color: #1e293b; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 8px; overflow: hidden;">
      <div style="background: #008fbe; padding: 24px; text-align: center;">
        <h1 style="color: #ffffff; margin: 0; font-size: 20px; font-weight: 800; letter-spacing: 0.5px;">CARTE BLANCHE</h1>
        <p style="color: #e0f2fe; margin: 6px 0 0 0; font-size: 14px; font-weight: 600;">Signature Required</p>
        <p style="color: #ffffff; margin: 4px 0 0 0; font-size: 15px; font-weight: 700;">${formTitle}</p>
      </div>
      <div style="padding: 24px;">
        <p style="font-size: 15px; margin: 0 0 16px 0;">Dear <strong>${prod}</strong>,</p>
        <p style="font-size: 14px; line-height: 1.5; margin: 0 0 16px 0;">
          <strong>${contrib}</strong> has completed and digitally signed the <strong>${formTitle}</strong>.
        </p>
        <div style="background: #f8fafc; border-left: 4px solid #008fbe; padding: 14px 18px; margin: 0 0 20px 0; border-radius: 0 6px 6px 0;">
          <p style="margin: 0 0 6px 0; font-size: 13px;"><b>Story:</b> ${story}</p>
          <p style="margin: 0 0 6px 0; font-size: 13px;"><b>Commission #:</b> ${comm}</p>
          <p style="margin: 0; font-size: 13px;"><b>Contributor:</b> ${contrib}</p>
        </div>
        <p style="font-size: 13px; line-height: 1.5; color: #475569; margin: 0 0 24px 0;">
          Per legal requirements, this agreement will only be dispatched to <strong>release@carteblanche.co.za</strong> once your producer counter-signature has been recorded.
        </p>
        <div style="text-align: center; margin: 28px 0;">
          <a href="${countersignUrl}" style="background-color: #008fbe; color: #ffffff; padding: 14px 28px; text-decoration: none; border-radius: 6px; font-weight: bold; font-size: 15px; display: inline-block;">
            ✍️ Review &amp; Countersign Agreement
          </a>
        </div>
        <p style="font-size: 12px; color: #94a3b8; line-height: 1.4; word-break: break-all; margin: 20px 0 0 0;">
          Direct link: <a href="${countersignUrl}" style="color: #008fbe;">${countersignUrl}</a>
        </p>
      </div>
      <div style="background: #f1f5f9; padding: 12px 24px; text-align: center; border-top: 1px solid #e2e8f0;">
        <p style="margin: 0; font-size: 11px; color: #64748b;">Carte Blanche Digital Release System &bull; Confidential</p>
      </div>
    </div>
  `.trim();

  const mailOptions = {
    from: `"Forms Hub - Carte Blanche" <${process.env.EMAIL_USER}>`,
    to: producerEmail,
    subject,
    html
  };
  await transporter.sendMail(mailOptions);
}

// Helper to save submission to Storage and Firestore
async function saveSubmission(req, formType, filename, pdfBuffer, metadata) {
  // We try multiple possible default bucket names to resolve potential 404s
  const possibleBuckets = [
    'cb-deliverables.appspot.com',
    'cb-deliverables.firebasestorage.app'
  ];

  let savedToStorage = false;
  let finalStoragePath = '';

  for (const bucketName of possibleBuckets) {
    try {
      const bucket = admin.storage().bucket(bucketName);
      finalStoragePath = `submissions/${formType}/${Date.now()}_${filename.replace(/[^a-zA-Z0-9_\-\.]/g, '')}`;
      const file = bucket.file(finalStoragePath);
      await file.save(pdfBuffer, { contentType: 'application/pdf' });
      savedToStorage = true;
      console.log(`Successfully saved to storage bucket: ${bucketName}`);
      break; 
    } catch (error) {
      console.warn(`Storage attempt failed for bucket ${bucketName}: ${error.message}`);
    }
  }

  if (!savedToStorage) {
    console.error('CRITICAL: Failed to save PDF to ANY storage bucket.');
    throw new Error('Storage failure: Could not save PDF to any known bucket.');
  }

  try {
    const docData = {
      formType,
      filename,
      storagePath: finalStoragePath,
      submittedBy: req.user ? req.user.uid : 'guest_participant',
      submittedByEmail: (req.user && req.user.email) || metadata.email || 'guest_participant',
      submittedAt: admin.firestore.FieldValue.serverTimestamp(),
      ...metadata
    };

    const commNum = metadata.commissionNumber || metadata.commission_number;
    if (commNum && commNum.trim() && commNum.trim() !== 'N/A' && commNum.trim() !== '—') {
      try {
        const propSnap = await admin.firestore().collection('proposals')
          .where('commissionNumber', '==', commNum.trim())
          .limit(1)
          .get();
        if (!propSnap.empty) {
          docData.proposalId = propSnap.docs[0].id;
          docData.projectId = propSnap.docs[0].id;
          docData.storyTitle = docData.storyTitle || propSnap.docs[0].data().story_title;
        }
      } catch (err) {}
    }

    const docRef = await admin.firestore().collection('submissions').add(docData);
    console.log(`Saved submission ${formType} to Firestore with ID ${docRef.id}.`);
    return { firestoreDocId: docRef.id };
  } catch (error) {
    console.error(`Error saving Firestore document:`, error);
    throw error;
  }
}

app.post('/api/send-control-sheet', async (req, res, next) => {
  try {
    const { fields, file } = await parseMultipart(req);
    
    if (!file) {
      return res.status(400).json({ success: false, error: 'No PDF file provided.' });
    }

    const { txDate, season, episode, uid, duration } = fields;
    const pdfBuffer = file;
    const displayDate = formatDisplayDate(txDate);
    console.log(`Received Control Sheet S${season}E${episode}. Size: ${(pdfBuffer.length / 1024 / 1024).toFixed(2)} MB`);

    const subject = `S${season || '?'}E${episode || '?'} FCC - Carte Blanche TX${displayDate}`;

    const htmlBody = `
      <h2>FINAL CONTROL SHEET</h2>
      <ul>
        <li><strong>TX Date:</strong> ${displayDate}</li>
        <li><strong>Season:</strong> ${season || 'N/A'}</li>
        <li><strong>Episode:</strong> ${episode || 'N/A'}</li>
        <li><strong>UID:</strong> ${uid || 'N/A'}</li>
        <li><strong>Total Episode Duration:</strong> ${duration || 'N/A'}</li>
      </ul>
      <p>Please find the Final Control Sheet PDF attached.</p>
    `;

    const mailOptions = {
        from: `"Carte Blanche Deliverables" <${process.env.EMAIL_USER}>`,
        to: process.env.TARGET_EMAIL,
        subject,
        html: htmlBody,
        attachments: [
            {
                filename: `S${season || '?'}E${episode || '?'}_FCC_TX${(txDate || 'Date').replace(/\s+/g, '_')}.pdf`,
                content: pdfBuffer,
                contentType: 'application/pdf'
            }
        ]
    };

    // 1. Save to Firebase (Independent)
    let savedToFirebase = false;
    try {
      await saveSubmission(req, 'control_sheet', `S${season || '?'}E${episode || '?'}_FCC.pdf`, pdfBuffer, {
        season,
        episode,
        txDate,
        uid,
        duration
      });
      savedToFirebase = true;
    } catch (dbError) {
      console.error('Local DB save failed, continuing to email:', dbError);
    }
    
    // 2. Send email
    try {
      const info = await transporter.sendMail(mailOptions);
      console.log('Local Email sent: ' + info.response);
      res.status(200).json({ 
        success: true, 
        message: savedToFirebase 
          ? 'Control sheet sent and saved successfully!' 
          : 'Control sheet sent, but could not be saved to local portal.' 
      });
    } catch (emailError) {
      console.error('Local Email failed:', emailError);
      if (savedToFirebase) {
         res.status(200).json({ 
           success: true, 
           message: 'Successfully saved to portal, but email notification failed.' 
         });
      } else {
         throw emailError;
      }
    }

  } catch (error) {
    console.error('Error processing local control sheet:', error);
    res.status(500).json({ success: false, error: 'Failed to process submission locally.', details: error.message });
  }
});

app.post('/api/send-footage-agreement', async (req, res, next) => {
  try {
    const { fields, file } = await parseMultipart(req);
    
    if (!file) {
      return res.status(400).json({ success: false, error: 'No PDF file provided.' });
    }

    // Handle individual Footage Agreement (rights holder / licensor)
    if (fields.licensorName || fields.footageDescription) {
      const { licensorName, licensorEntity, phone, email, footageDescription, courtesyCredit, storyName, commissionNumber, broadcastDate } = fields;
      const submitterEmail = (req.user && req.user.email) || fields.submittedByEmail || email;
      const producerEmail = fields.producerEmail || fields.producer_email;
      const toRecipients = getFormRecipients('footage_agreement', submitterEmail, producerEmail);

      const commNum = commissionNumber || fields.commission_number || 'N/A';
      const storyTitle = storyName || fields.storyTitle || 'Story';
      const producerName = getProducerName(req, fields);

      const { subject, html } = buildFormEmailDetails({
        formTitle: 'Footage Agreement',
        commissionNumber: commNum,
        storyTitle,
        producerName
      });

      const mailOptions = {
        from: buildFromName('Footage Agreement'),
        to: toRecipients,
        subject,
        html,
        attachments: [{ filename: buildPdfFilename(commNum, storyTitle, 'Footage Agreement'), content: file, contentType: 'application/pdf' }]
      };

      await transporter.sendMail(mailOptions);
      await saveSubmission(req, 'footage_agreement', buildPdfFilename(commNum, storyTitle, 'Footage Agreement'), file, {
        licensorName, licensorEntity, phone, email, footageDescription, courtesyCredit, storyName: storyTitle, commissionNumber: commNum, broadcastDate, producerName, ...fields
      });
      return res.status(200).json({ success: true, message: 'Footage agreement sent successfully!' });
    }

    const { tx_date, season, episode, uid_number, total_duration } = fields;
    const submitterEmail = (req.user && req.user.email) || fields.submittedByEmail || fields.email;
    const toRecipients = getFormRecipients('footage_agreement', submitterEmail);
    const pdfBuffer = file;
    const displayDate = formatDisplayDate(tx_date);
    console.log(`Received Episode Footage Declaration S${season}E${episode}. Size: ${(pdfBuffer.length / 1024 / 1024).toFixed(2)} MB`);

    const commissionNumber = fields.commissionNumber || fields.commission_number || uid_number || 'N/A';
    const storyTitle = fields.storyTitle || fields.storyName || (season && episode ? `S${season} E${episode}` : 'Footage Agreement');
    const producerName = getProducerName(req, fields);

    const { subject, html } = buildFormEmailDetails({
      formTitle: 'Footage Agreement',
      commissionNumber,
      storyTitle,
      producerName
    });

    const mailOptions = {
        from: buildFromName('Footage Agreement'),
        to: toRecipients,
        subject,
        html,
        attachments: [
            {
                filename: buildPdfFilename(commissionNumber, storyTitle, 'Footage Agreement'),
                content: pdfBuffer,
                contentType: 'application/pdf'
            }
        ]
    };

    const info = await transporter.sendMail(mailOptions);
    console.log('Footage Declaration Email sent: ' + info.response);
    
    // Save to Firebase
    await saveSubmission(req, 'episode_footage', buildPdfFilename(commissionNumber, storyTitle, 'Footage Agreement'), pdfBuffer, {
      season,
      episode,
      txDate: tx_date,
      uid: uid_number,
      duration: total_duration,
      commissionNumber,
      storyTitle,
      producerName
    });

    res.status(200).json({ success: true, message: 'Footage declaration sent successfully!' });

  } catch (error) {
    console.error('Error sending footage declaration:', error);
    res.status(500).json({ success: false, error: 'Failed to send agreement due to an internal error.', details: error.message });
  }
});

app.get('/api/get-form-for-countersign/:id', async (req, res) => {
  try {
    const { id } = req.params;
    if (!id) return res.status(400).json({ success: false, error: 'Submission ID is required.' });

    const doc = await admin.firestore().collection('submissions').doc(id).get();
    if (!doc.exists) {
      return res.status(404).json({ success: false, error: 'Agreement record not found.' });
    }

    const data = doc.data();
    res.json({
      success: true,
      submission: {
        id: doc.id,
        ...data
      }
    });
  } catch (error) {
    console.error('Error fetching agreement for countersign:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

app.post('/api/countersign-form', async (req, res) => {
  try {
    const { fields, file } = await parseMultipart(req);
    const { submissionId, producerSignature, producerName, producerEmail } = fields;

    if (!submissionId) {
      return res.status(400).json({ success: false, error: 'Missing submission ID for countersignature.' });
    }

    const subDocRef = admin.firestore().collection('submissions').doc(submissionId);
    const subDoc = await subDocRef.get();
    if (!subDoc.exists) {
      return res.status(404).json({ success: false, error: 'Original agreement submission not found.' });
    }

    const subData = subDoc.data();
    const formType = subData.formType || 'participant_release';
    const formTitleMap = {
      participant_release: 'Participant Release Form',
      minor_release: 'Minor Release Form',
      location_agreement: 'Location Agreement',
      footage_agreement: 'Footage Agreement',
      footage_release_agreement: 'Footage Agreement',
      music_agreement: 'Music Agreement'
    };
    const formTitle = formTitleMap[formType] || 'Release Agreement';

    const pName = producerName || subData.producerName || 'Producer';
    const pEmail = producerEmail || subData.producerEmail || '';
    const commNum = subData.commissionNumber || 'N/A';
    const storyTitle = subData.storyName || subData.storyTitle || 'Story';
    const submitterEmail = subData.submittedByEmail || subData.email || '';

    // Update Firestore submission record
    const updatePayload = {
      status: 'completed',
      producerSignature: producerSignature || null,
      producerName: pName,
      producerEmail: pEmail,
      countersignedAt: admin.firestore.FieldValue.serverTimestamp(),
      completedAt: admin.firestore.FieldValue.serverTimestamp()
    };

    if (!subData.proposalId && commNum && commNum.trim() && commNum.trim() !== 'N/A' && commNum.trim() !== '—') {
      try {
        const propSnap = await admin.firestore().collection('proposals')
          .where('commissionNumber', '==', commNum.trim())
          .limit(1)
          .get();
        if (!propSnap.empty) {
          updatePayload.proposalId = propSnap.docs[0].id;
          updatePayload.projectId = propSnap.docs[0].id;
        }
      } catch (err) {}
    }

    await subDocRef.update(updatePayload);

    // Build finalized email details
    const { subject, html } = buildFormEmailDetails({
      formTitle: formTitle,
      commissionNumber: commNum,
      storyTitle: storyTitle,
      producerName: pName
    });

    const toRecipients = getFormRecipients(formType, submitterEmail, pEmail);
    const mailOptions = {
      from: buildFromName(formTitle),
      to: toRecipients,
      subject,
      html,
      attachments: file ? [{ filename: buildPdfFilename(commNum, storyTitle, formTitle), content: file, contentType: 'application/pdf' }] : []
    };

    await transporter.sendMail(mailOptions);
    res.json({ success: true, status: 'completed', message: 'Agreement successfully countersigned and dispatched.' });
  } catch (error) {
    console.error('Error countersigning agreement:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

app.post('/api/send-footage-release-agreement', async (req, res, next) => {
  try {
    const { fields, file } = await parseMultipart(req);
    if (!file) return res.status(400).json({ success: false, error: 'No PDF file provided.' });

    const footageOwnerName = fields.footageOwnerName || fields.licensorName || fields.ownerName || fields.fullName || 'Footage Owner';
    const footageOwnerCompany = fields.footageOwnerCompany || fields.licensorEntity || '';
    const footageDescription = fields.footageDescription || '';
    const courtesyCredit = fields.courtesyCredit || '';
    const broadcastDated = fields.broadcastDated || fields.broadcastDate || '';
    const phone = fields.ownerPhone || fields.phone || '';
    const email = fields.ownerEmail || fields.email || '';
    const submitterEmail = (req.user && req.user.email) || fields.submittedByEmail || email;
    const producerEmail = fields.producerEmail || fields.producer_email;

    const commNum = fields.commissionNumber || fields.commission_number || 'N/A';
    const storyTitle = fields.storyTitle || fields.storyName || 'Story';
    const producerName = getProducerName(req, fields);

    const hasProducerSig = Boolean(fields.producerSignature && fields.producerSignature.trim().length > 100);
    const formStatus = hasProducerSig ? 'completed' : 'pending_countersignature';

    const dbResult = await saveSubmission(req, 'footage_agreement', buildPdfFilename(commNum, storyTitle, 'Footage Agreement'), file, {
      footageOwnerName,
      footageOwnerCompany,
      licensorName: footageOwnerName,
      licensorEntity: footageOwnerCompany,
      ownerName: footageOwnerName,
      phone,
      email,
      footageDescription,
      courtesyCredit,
      storyTitle,
      storyName: storyTitle,
      commissionNumber: commNum,
      broadcastDated,
      broadcastDate: broadcastDated,
      producerName,
      producerEmail,
      status: formStatus,
      participantSignature: fields.participantSignature || null,
      producerSignature: hasProducerSig ? fields.producerSignature : null,
      completedAt: hasProducerSig ? admin.firestore.FieldValue.serverTimestamp() : null,
      ...fields
    });

    if (hasProducerSig) {
      const { subject, html } = buildFormEmailDetails({
        formTitle: 'Footage Agreement',
        commissionNumber: commNum,
        storyTitle,
        producerName
      });
      const toRecipients = getFormRecipients('footage_agreement', submitterEmail, producerEmail);
      const mailOptions = {
        from: buildFromName('Footage Agreement'),
        to: toRecipients,
        subject,
        html,
        attachments: [{ filename: buildPdfFilename(commNum, storyTitle, 'Footage Agreement'), content: file, contentType: 'application/pdf' }]
      };
      await transporter.sendMail(mailOptions);
    } else {
      await sendCountersignNotification({
        submissionId: dbResult.firestoreDocId,
        formType: 'footage_agreement',
        formTitle: 'Footage Agreement',
        commissionNumber: commNum,
        storyTitle,
        producerName,
        producerEmail,
        contributorName: footageOwnerName,
        req
      });
    }

    res.status(200).json({ success: true, status: formStatus, firestoreDocId: dbResult ? dbResult.firestoreDocId : null });
  } catch (error) {
    console.error('Error sending footage agreement:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

app.post('/api/send-participant-release', async (req, res, next) => {
  try {
    const { fields, file } = await parseMultipart(req);
    if (!file) return res.status(400).json({ success: false, error: 'No PDF file provided.' });

    const fullName = fields.participantName || fields.participant || fields.fullName || 'Participant';
    const idNumber = fields.idNumber || fields.participantId || '';
    const phone = fields.participantContact || fields.contactNumber || fields.participantCell || fields.cellNumber || fields.phone || '';
    const email = fields.participantEmail || fields.email || '';
    const storyTitle = fields.storyTitle || fields.storyName || 'Story';
    const storyName = storyTitle;
    const submitterEmail = (req.user && req.user.email) || fields.submittedByEmail || email;
    const producerEmail = fields.producerEmail || fields.producer_email;

    const commissionNumber = fields.commissionNumber || fields.commission_number || 'N/A';
    const producerName = getProducerName(req, fields);

    const hasProducerSig = Boolean(fields.producerSignature && fields.producerSignature.trim().length > 100);
    const formStatus = hasProducerSig ? 'completed' : 'pending_countersignature';

    const dbResult = await saveSubmission(req, 'participant_release', buildPdfFilename(commissionNumber, storyTitle, 'Participant Release Form'), file, {
      fullName,
      participantName: fullName,
      idNumber,
      phone,
      contactNumber: phone,
      cellNumber: phone,
      participantContact: phone,
      participantCell: phone,
      email,
      participantEmail: email,
      storyName,
      storyTitle,
      commissionNumber,
      producerName,
      producerEmail,
      participantSignedAt: fields.participantSignedAt || fields.signedAt || null,
      participantSignedDate: fields.participantSignedDate || fields.signedDate || null,
      producerSignedAt: fields.producerSignedAt || null,
      producerSignedDate: fields.producerSignedDate || null,
      status: formStatus,
      participantSignature: fields.participantSignature || null,
      producerSignature: hasProducerSig ? fields.producerSignature : null,
      completedAt: hasProducerSig ? admin.firestore.FieldValue.serverTimestamp() : null
    });

    if (hasProducerSig) {
      const { subject, html } = buildFormEmailDetails({
        formTitle: 'Participant Release Form',
        commissionNumber,
        storyTitle,
        producerName
      });
      const toRecipients = getFormRecipients('participant_release', submitterEmail, producerEmail);
      const mailOptions = {
        from: buildFromName('Participant Release'),
        to: toRecipients,
        subject,
        html,
        attachments: [{ filename: buildPdfFilename(commissionNumber, storyTitle, 'Participant Release Form'), content: file, contentType: 'application/pdf' }]
      };
      await transporter.sendMail(mailOptions);
    } else {
      await sendCountersignNotification({
        submissionId: dbResult.firestoreDocId,
        formType: 'participant_release',
        formTitle: 'Participant Release Form',
        commissionNumber,
        storyTitle,
        producerName,
        producerEmail,
        contributorName: fullName,
        req
      });
    }

    res.status(200).json({ success: true, status: formStatus, firestoreDocId: dbResult ? dbResult.firestoreDocId : null });
  } catch (error) {
    console.error('Error sending participant release:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

app.post('/api/send-minor-release', async (req, res, next) => {
  try {
    const { fields, file } = await parseMultipart(req);
    if (!file) return res.status(400).json({ success: false, error: 'No PDF file provided.' });

    const childName = fields.childName || fields.minorName || '';
    const parentName = fields.parentName || fields.guardianName || fields.fullName || 'Parent/Guardian';
    const parentIdNumber = fields.parentIdNumber || fields.parentId || fields.guardianId || '';
    const guardianName = parentName;
    const guardianId = parentIdNumber;
    const minorName = childName;
    const minorAge = fields.minorAge || '';
    const phone = fields.parentContact || fields.parentCell || fields.parentPhone || fields.ownerPhone || fields.phone || fields.contactNumber || fields.cellNumber || '';
    const email = fields.parentEmail || fields.ownerEmail || fields.email || fields.guardianEmail || '';
    const submitterEmail = (req.user && req.user.email) || fields.submittedByEmail || email;
    const producerEmail = fields.producerEmail || fields.producer_email;

    const commissionNumber = fields.commissionNumber || fields.commission_number || 'N/A';
    const storyTitle = fields.storyTitle || fields.storyName || 'Story';
    const storyName = storyTitle;
    const producerName = getProducerName(req, fields);

    const hasProducerSig = Boolean(fields.producerSignature && fields.producerSignature.trim().length > 100);
    const formStatus = hasProducerSig ? 'completed' : 'pending_countersignature';

    const dbResult = await saveSubmission(req, 'minor_release', buildPdfFilename(commissionNumber, storyTitle, 'Minor Release Form'), file, {
      childName, minorName, minorAge,
      parentName, guardianName, fullName: parentName,
      parentIdNumber, guardianId: parentIdNumber, parentId: parentIdNumber,
      phone, email,
      parentContact: phone, parentCell: phone, parentEmail: email,
      contactNumber: phone, cellNumber: phone,
      storyName, storyTitle,
      commissionNumber, producerName, producerEmail,
      parentSignedAt: fields.parentSignedAt || fields.signedAt || null,
      parentSignedDate: fields.parentSignedDate || fields.signedDate || null,
      producerSignedAt: fields.producerSignedAt || null,
      producerSignedDate: fields.producerSignedDate || null,
      status: formStatus,
      guardianSignature: fields.parentSignature || fields.guardianSignature || fields.participantSignature || null,
      parentSignature: fields.parentSignature || fields.guardianSignature || fields.participantSignature || null,
      producerSignature: hasProducerSig ? fields.producerSignature : null,
      completedAt: hasProducerSig ? admin.firestore.FieldValue.serverTimestamp() : null
    });

    if (hasProducerSig) {
      const { subject, html } = buildFormEmailDetails({
        formTitle: 'Minor Release Form',
        commissionNumber,
        storyTitle,
        producerName
      });
      const toRecipients = getFormRecipients('minor_release', submitterEmail, producerEmail);
      const mailOptions = {
        from: buildFromName('Minor Release'),
        to: toRecipients,
        subject,
        html,
        attachments: [{ filename: buildPdfFilename(commissionNumber, storyTitle, 'Minor Release Form'), content: file, contentType: 'application/pdf' }]
      };
      await transporter.sendMail(mailOptions);
    } else {
      await sendCountersignNotification({
        submissionId: dbResult.firestoreDocId,
        formType: 'minor_release',
        formTitle: 'Minor Release Form',
        commissionNumber,
        storyTitle,
        producerName,
        producerEmail,
        contributorName: `${guardianName} (Parent/Guardian of ${minorName})`,
        req
      });
    }

    res.status(200).json({ success: true, status: formStatus, firestoreDocId: dbResult ? dbResult.firestoreDocId : null });
  } catch (error) {
    console.error('Error sending minor release:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

app.post('/api/send-location-agreement', async (req, res, next) => {
  try {
    const { fields, file } = await parseMultipart(req);
    if (!file) return res.status(400).json({ success: false, error: 'No PDF file provided.' });

    const locationOwnerName = fields.locationOwnerName || fields.ownerName || fields.fullName || fields.contributorName;
    const locationAddress = fields.locationAddress || fields.propertyAddress;
    const dateOfFilming = fields.dateOfFilming || fields.filmingDate || '';
    const ownerSignedAt = fields.ownerSignedAt || fields.signedAt || '';
    const ownerSignedDate = fields.ownerSignedDate || fields.signedDate || '';
    const producerSignedAt = fields.producerSignedAt || '';
    const producerSignedDate = fields.producerSignedDate || '';

    const phone = fields.ownerContact || fields.ownerCell || fields.ownerPhone || fields.phone || fields.contactNumber || fields.cellNumber || '';
    const email = fields.ownerEmail || fields.email || '';
    const ownerId = fields.ownerId || '';
    const submitterEmail = (req.user && req.user.email) || fields.submittedByEmail || email;
    const producerEmail = fields.producerEmail || fields.producer_email;

    const commissionNumber = fields.commissionNumber || fields.commission_number || 'N/A';
    const storyTitle = fields.storyTitle || fields.storyName || 'Story';
    const producerName = getProducerName(req, fields);

    const hasProducerSig = Boolean(fields.producerSignature && fields.producerSignature.trim().length > 100);
    const formStatus = hasProducerSig ? 'completed' : 'pending_countersignature';

    const dbResult = await saveSubmission(req, 'location_agreement', buildPdfFilename(commissionNumber, storyTitle, 'Location Agreement'), file, {
      locationOwnerName,
      ownerName: locationOwnerName,
      fullName: locationOwnerName,
      contributorName: locationOwnerName || 'Location Owner',
      locationAddress,
      propertyAddress: locationAddress,
      dateOfFilming,
      filmingDate: dateOfFilming,
      ownerSignedAt,
      ownerSignedDate,
      producerSignedAt,
      producerSignedDate,
      ownerId,
      phone,
      contactNumber: phone,
      cellNumber: phone,
      ownerContact: phone,
      ownerCell: phone,
      email,
      ownerEmail: email,
      storyName: storyTitle,
      storyTitle,
      commissionNumber,
      producerName,
      producerEmail,
      status: formStatus,
      ownerSignature: fields.ownerSignature || fields.participantSignature || null,
      participantSignature: fields.ownerSignature || fields.participantSignature || null,
      producerSignature: hasProducerSig ? fields.producerSignature : null,
      completedAt: hasProducerSig ? admin.firestore.FieldValue.serverTimestamp() : null
    });

    if (hasProducerSig) {
      const { subject, html } = buildFormEmailDetails({
        formTitle: 'Location Agreement',
        commissionNumber,
        storyTitle,
        producerName
      });
      const toRecipients = getFormRecipients('location_agreement', submitterEmail, producerEmail);
      const mailOptions = {
        from: buildFromName('Location Agreement'),
        to: toRecipients,
        subject,
        html,
        attachments: [{ filename: buildPdfFilename(commissionNumber, storyTitle, 'Location Agreement'), content: file, contentType: 'application/pdf' }]
      };
      await transporter.sendMail(mailOptions);
    } else {
      await sendCountersignNotification({
        submissionId: dbResult.firestoreDocId,
        formType: 'location_agreement',
        formTitle: 'Location Agreement',
        commissionNumber,
        storyTitle,
        producerName,
        producerEmail,
        contributorName: ownerName,
        req
      });
    }

    res.status(200).json({ success: true, status: formStatus, firestoreDocId: dbResult ? dbResult.firestoreDocId : null });
  } catch (error) {
    console.error('Error sending location agreement:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

app.post('/api/send-music-agreement', async (req, res, next) => {
  try {
    const { fields, file } = await parseMultipart(req);
    if (!file) return res.status(400).json({ success: false, error: 'No PDF file provided.' });

    const musicOwnerName = fields.musicOwnerName || fields.artistName || fields.fullName || fields.contributorName;
    const musicOwnerCompany = fields.musicOwnerCompany || fields.publisherName;
    const broadcastDate = fields.broadcastDate || '';
    const ownerSignedAt = fields.ownerSignedAt || fields.signedAt || '';
    const ownerSignedDate = fields.ownerSignedDate || fields.signedDate || '';
    const producerSignedAt = fields.producerSignedAt || '';
    const producerSignedDate = fields.producerSignedDate || '';
    const musicTracks = fields.musicTracks || fields.trackTitle || fields.musicTrackTitle || '';

    const phone = fields.ownerContact || fields.ownerCell || fields.ownerPhone || fields.musicOwnerPhone || fields.phone || fields.contactNumber || fields.cellNumber || '';
    const email = fields.ownerEmail || fields.musicOwnerEmail || fields.email || '';
    const trackDuration = fields.trackDuration || '';
    const submitterEmail = (req.user && req.user.email) || fields.submittedByEmail || email;
    const producerEmail = fields.producerEmail || fields.producer_email;

    const commissionNumber = fields.commissionNumber || fields.commission_number || 'N/A';
    const storyTitle = fields.storyTitle || fields.storyName || 'Story';
    const producerName = getProducerName(req, fields);

    const hasProducerSig = Boolean(fields.producerSignature && fields.producerSignature.trim().length > 100);
    const formStatus = hasProducerSig ? 'completed' : 'pending_countersignature';

    const dbResult = await saveSubmission(req, 'music_agreement', buildPdfFilename(commissionNumber, storyTitle, 'Music Agreement'), file, {
      musicOwnerName,
      musicOwnerCompany,
      artistName: musicOwnerName,
      publisherName: musicOwnerCompany,
      fullName: musicOwnerName,
      contributorName: musicOwnerName || 'Music Owner',
      broadcastDate,
      ownerSignedAt,
      ownerSignedDate,
      producerSignedAt,
      producerSignedDate,
      musicTracks,
      trackTitle: musicTracks,
      phone,
      contactNumber: phone,
      cellNumber: phone,
      ownerContact: phone,
      ownerCell: phone,
      musicOwnerPhone: phone,
      email,
      ownerEmail: email,
      musicOwnerEmail: email,
      trackDuration,
      storyName: storyTitle,
      storyTitle,
      commissionNumber,
      producerName,
      producerEmail,
      status: formStatus,
      ownerSignature: fields.ownerSignature || fields.artistSignature || fields.participantSignature || null,
      artistSignature: fields.ownerSignature || fields.artistSignature || fields.participantSignature || null,
      participantSignature: fields.ownerSignature || fields.artistSignature || fields.participantSignature || null,
      producerSignature: hasProducerSig ? fields.producerSignature : null,
      completedAt: hasProducerSig ? admin.firestore.FieldValue.serverTimestamp() : null
    });

    if (hasProducerSig) {
      const { subject, html } = buildFormEmailDetails({
        formTitle: 'Music Agreement',
        commissionNumber,
        storyTitle,
        producerName
      });
      const toRecipients = getFormRecipients('music_agreement', submitterEmail, producerEmail);
      const mailOptions = {
        from: buildFromName('Music Agreement'),
        to: toRecipients,
        subject,
        html,
        attachments: [{ filename: buildPdfFilename(commissionNumber, storyTitle, 'Music Agreement'), content: file, contentType: 'application/pdf' }]
      };
      await transporter.sendMail(mailOptions);
    } else {
      await sendCountersignNotification({
        submissionId: dbResult.firestoreDocId,
        formType: 'music_agreement',
        formTitle: 'Music Agreement',
        commissionNumber,
        storyTitle,
        producerName,
        producerEmail,
        contributorName: artistName,
        req
      });
    }

    res.status(200).json({ success: true, status: formStatus, firestoreDocId: dbResult ? dbResult.firestoreDocId : null });
  } catch (error) {
    console.error('Error sending music agreement:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

app.post('/api/send-travel-booking', async (req, res, next) => {
  try {
    const { fields, file } = await parseMultipart(req);
    if (!file) return res.status(400).json({ success: false, error: 'No PDF file provided.' });

    const nameAndSurname = fields.nameAndSurname || fields.travelerName || fields.fullName || 'Traveller';
    const email = fields.email || '';
    const submitterEmail = (req.user && req.user.email) || fields.submittedByEmail || email;
    const producerEmail = fields.producerEmail || fields.producer_email;
    const toRecipients = getFormRecipients('travel_booking', submitterEmail, producerEmail);

    const commissionNumber = fields.commissionNumber || fields.commission_number || 'N/A';
    const storyTitle = fields.storyName || fields.storyTitle || 'Story';
    const producerName = getProducerName(req, fields);

    const { subject, html } = buildFormEmailDetails({
      formTitle: 'Travel Booking Form',
      commissionNumber,
      storyTitle,
      producerName
    });

    const mailOptions = {
        from: buildFromName('Travel Booking'),
        to: toRecipients,
        subject,
        html,
        attachments: [{ filename: buildPdfFilename(commissionNumber, storyTitle, 'Travel Booking Form'), content: file, contentType: 'application/pdf' }]
    };

    await transporter.sendMail(mailOptions);
    await saveSubmission(req, 'travel_booking', buildPdfFilename(commissionNumber, storyTitle, 'Travel Booking Form'), file, {
      nameAndSurname,
      travelerName: nameAndSurname,
      fullName: nameAndSurname,
      contributorName: nameAndSurname,
      email,
      storyName: storyTitle,
      storyTitle,
      commissionNumber,
      producerName,
      status: 'completed',
      ...fields
    });
    res.status(200).json({ success: true, message: 'Travel booking request sent successfully!' });
  } catch (error) {
    console.error('Error sending travel booking request:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

app.post('/api/send-insert-footage', async (req, res, next) => {
  try {
    const { fields, file } = await parseMultipart(req);
    
    if (!file) {
      return res.status(400).json({ success: false, error: 'No PDF file provided.' });
    }

    const { commission_number, story_name, producer_name, delivery_date } = fields;
    const submitterEmail = (req.user && req.user.email) || fields.submittedByEmail || fields.email;
    const producerEmail = fields.producerEmail || fields.producer_email;
    const toRecipients = getFormRecipients('insert_footage', submitterEmail, producerEmail);
    const pdfBuffer = file;
    console.log(`Received Insert Footage for ${story_name}. Size: ${(pdfBuffer.length / 1024 / 1024).toFixed(2)} MB`);

    const { subject, html } = buildFormEmailDetails({
      formTitle: 'Insert Sheet / Footage Declaration',
      commissionNumber: commission_number || 'N/A',
      storyTitle: story_name || 'Story',
      producerName: producer_name || getProducerName(req, fields)
    });

    const mailOptions = {
        from: `"Carte Blanche Deliverables" <${process.env.EMAIL_USER}>`,
        to: toRecipients,
        subject,
        html,
        attachments: [
            {
                filename: `InsertFootage_${(story_name || 'Story').replace(/\s+/g, '_')}.pdf`,
                content: pdfBuffer,
                contentType: 'application/pdf'
            }
        ]
    };

    const info = await transporter.sendMail(mailOptions);
    console.log('Insert Footage Email sent: ' + info.response);

    // Construct the structured footage array
    const footage = [];
    const types = Array.isArray(fields['type[]']) ? fields['type[]'] : [fields['type[]']];
    const clipNames = Array.isArray(fields['clip_name[]']) ? fields['clip_name[]'] : [fields['clip_name[]']];
    const descriptions = Array.isArray(fields['description[]']) ? fields['description[]'] : [fields['description[]']];
    const sources = Array.isArray(fields['source[]']) ? fields['source[]'] : [fields['source[]']];
    const contacts = Array.isArray(fields['contact[]']) ? fields['contact[]'] : [fields['contact[]']];
    const agreements = Array.isArray(fields['agreement[]']) ? fields['agreement[]'] : [fields['agreement[]']];
    const tcInList = Array.isArray(fields['tc_in[]']) ? fields['tc_in[]'] : [fields['tc_in[]']];
    const tcOutList = Array.isArray(fields['tc_out[]']) ? fields['tc_out[]'] : [fields['tc_out[]']];
    const durations = Array.isArray(fields['duration[]']) ? fields['duration[]'] : [fields['duration[]']];
    const licenceReqList = Array.isArray(fields['licence_req[]']) ? fields['licence_req[]'] : [fields['licence_req[]']];
    const licencePeriodList = Array.isArray(fields['licence_period[]']) ? fields['licence_period[]'] : [fields['licence_period[]']];
    const resaleList = Array.isArray(fields['resale[]']) ? fields['resale[]'] : [fields['resale[]']];

    if (types && types.length > 0) {
      for (let i = 0; i < types.length; i++) {
        // Only add if there is at least a clip name or description
        if (clipNames[i] || descriptions[i]) {
          footage.push({
            type: types[i],
            clip_name: clipNames[i],
            description: descriptions[i],
            source: sources[i],
            contact: contacts[i],
            agreement: agreements[i],
            tc_in: tcInList[i],
            tc_out: tcOutList[i],
            duration: durations[i],
            licence_req: licenceReqList[i],
            licence_period: licencePeriodList[i],
            resale: resaleList[i]
          });
        }
      }
    }

    // Save to Firebase
    await saveSubmission(req, 'insert_footage', `InsertFootage_${(story_name || 'Story').replace(/\s+/g, '_')}.pdf`, pdfBuffer, {
      commissionNumber: commission_number,
      storyName: story_name,
      producerName: producer_name,
      deliveryDate: delivery_date,
      footage: footage
    });

    res.status(200).json({ success: true, message: 'Insert Footage Declaration sent successfully!' });

  } catch (error) {
    console.error('Error sending insert footage:', error);
    res.status(500).json({ success: false, error: 'Failed to send insert footage.', details: error.message });
  }
});

app.post('/api/send-insert-sheet', async (req, res, next) => {
  try {
    const { fields, file } = await parseMultipart(req);
    if (!file) return res.status(400).json({ success: false, error: 'No PDF file provided.' });

    const storyName = fields.storyTitle || fields.storyName || fields.story_name || 'Story';
    const storyTitle = storyName;
    const commissionNumber = fields.commissionNumber || fields.commission_number || fields.commNum || 'N/A';
    const producerName = getProducerName(req, fields);
    const presenter = fields.presenter || '';
    const dop = fields.dop || '';
    const camAssist = fields.camAssist || fields.cameraAssistant || '';
    const editor = fields.editor || '';
    const finalMix = fields.finalMix || fields.finalMixOperator || '';
    const deliveryDate = fields.deliveryDate || '';
    const insertDuration = fields.insertDuration || '';
    const thirdPartyFootage = fields.thirdPartyFootage || '';
    const submitterEmail = (req.user && req.user.email) || fields.submittedByEmail || fields.email;
    const toRecipients = getFormRecipients('insert_sheet', submitterEmail);

    const { subject, html } = buildFormEmailDetails({
      formTitle: 'Insert Sheet',
      commissionNumber,
      storyTitle: storyName,
      producerName
    });

    const mailOptions = {
      from: buildFromName('Insert Sheet'),
      to: toRecipients,
      subject,
      html,
      attachments: [{ filename: buildPdfFilename(commissionNumber, storyName, 'Insert Sheet'), content: file, contentType: 'application/pdf' }]
    };

    await transporter.sendMail(mailOptions);
    await saveSubmission(req, 'insert_sheet', buildPdfFilename(commissionNumber, storyName, 'Insert Sheet'), file, {
      storyTitle,
      storyName,
      commissionNumber,
      commNum: commissionNumber,
      producer: producerName,
      producerName,
      presenter,
      dop,
      camAssist,
      cameraAssistant: camAssist,
      editor,
      finalMix,
      finalMixOperator: finalMix,
      deliveryDate,
      insertDuration,
      thirdPartyFootage,
      credits: fields.credits || null,
      ...fields
    });
    res.status(200).json({ success: true, message: 'Insert sheet sent successfully!' });
  } catch (error) {
    console.error('Error sending insert sheet:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

app.get('/api/insert-footage-stories', async (req, res) => {
  try {
    const all = req.query.all === 'true';
    
    // 1. Fetch insert_footage submissions
    let subQuery = admin.firestore().collection('submissions')
      .where('formType', '==', 'insert_footage');
      
    if (!all) {
      const ninetyDaysAgo = new Date();
      ninetyDaysAgo.setDate(ninetyDaysAgo.getDate() - 90);
      subQuery = subQuery.where('submittedAt', '>=', ninetyDaysAgo);
    }
    
    const subSnapshot = await subQuery.orderBy('submittedAt', 'desc').get();

    // 2. Fetch accepted and paid proposals (filter date in-memory to avoid composite index requirement)
    const propQuery = admin.firestore().collection('proposals')
      .where('status', 'in', ['accepted', 'paid']);

    const propSnapshot = await propQuery.get();

    // 3. Combine and deduplicate
    const uniqueMap = new Map();
    
    subSnapshot.docs.forEach(doc => {
      const data = doc.data();
      const name = data.storyName || data.story_name || data.story_title || data.storyTitle || 'Unnamed Story';
      const key = `${name.toLowerCase().trim()}_${data.commissionNumber || ''}`;
      uniqueMap.set(key, {
        id: doc.id,
        storyName: name,
        submittedAt: data.submittedAt,
        footage: data.footage || []
      });
    });

    const ninetyDaysAgo = new Date();
    ninetyDaysAgo.setDate(ninetyDaysAgo.getDate() - 90);

    propSnapshot.docs.forEach(doc => {
      const data = doc.data();
      
      // Filter by date in memory if not requesting all
      if (!all && data.submittedAt) {
        const submittedDate = data.submittedAt._seconds 
          ? new Date(data.submittedAt._seconds * 1000) 
          : new Date(data.submittedAt);
        if (submittedDate < ninetyDaysAgo) {
          return; // Skip
        }
      }

      const name = data.story_title || data.storyName || data.story_name || data.storyTitle || 'Unnamed Story';
      const key = `${name.toLowerCase().trim()}_${data.commissionNumber || ''}`;
      if (!uniqueMap.has(key)) {
        uniqueMap.set(key, {
          id: doc.id,
          storyName: name,
          submittedAt: data.submittedAt,
          footage: []
        });
      }
    });
    
    const stories = Array.from(uniqueMap.values());
    
    // Sort by submittedAt descending (newest first)
    stories.sort((a, b) => {
      const timeA = a.submittedAt ? (a.submittedAt._seconds ? a.submittedAt._seconds * 1000 : new Date(a.submittedAt).getTime()) : 0;
      const timeB = b.submittedAt ? (b.submittedAt._seconds ? b.submittedAt._seconds * 1000 : new Date(b.submittedAt).getTime()) : 0;
      return timeB - timeA;
    });
    
    res.json({ success: true, stories });
  } catch (error) {
    console.error('Error fetching stories:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

app.get('/api/list-user-footage', async (req, res) => {
  try {
    const snapshot = await admin.firestore().collection('submissions')
      .where('submittedBy', '==', req.user.uid)
      .where('formType', '==', 'insert_footage')
      .get();
      
    const mapping = {};
    snapshot.docs.forEach(doc => {
      const data = doc.data();
      if (data.commissionNumber) {
        mapping[data.commissionNumber] = doc.id;
      }
    });
    
    res.json({ success: true, mapping });
  } catch (error) {
    console.error('Error listing user footage:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

app.get('/api/commissioned-stories', async (req, res) => {
  try {
    const userRole = (req.user && req.user.role) || '';
    const isAdmin = ['admin', 'super-admin', 'editorial-production'].includes(userRole);
    const userEmail = (req.user && req.user.email) ? req.user.email.toLowerCase() : '';
    const userId = (req.user && req.user.uid) || '';

    const db = admin.firestore();
    const proposalsSnap = await db.collection('proposals').get();

    const stories = [];
    proposalsSnap.docs.forEach(doc => {
      const data = doc.data();
      const status = (data.status || '').toLowerCase();
      const isCommissioned = status === 'accepted' || status === 'paid';
      if (!isCommissioned) return;

      const commNum = data.commissionNumber ? String(data.commissionNumber).trim() : '';
      if (!commNum || commNum === '—' || commNum === 'N/A') return;

      if (!isAdmin) {
        const subBy = (data.submittedBy || '').toLowerCase();
        const subEmail = (data.submittedByEmail || '').toLowerCase();
        const isMine = (userId && subBy === userId.toLowerCase()) || (userEmail && subEmail === userEmail);
        if (!isMine) return;
      }

      stories.push({
        id: doc.id,
        storyTitle: data.story_title || 'Untitled Story',
        commissionNumber: commNum,
        producerName: (data.submittedByName && data.submittedBySurname) 
          ? `${data.submittedByName} ${data.submittedBySurname}` 
          : (data.submittedByEmail || ''),
        producerEmail: data.submittedByEmail || '',
        status: data.status
      });
    });

    stories.sort((a, b) => a.storyTitle.localeCompare(b.storyTitle));
    res.json({ success: true, stories });
  } catch (error) {
    console.error('Error fetching commissioned stories:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

app.get('/api/proposal-legal-forms', async (req, res) => {
  try {
    const { proposalId, commNum } = req.query;
    const cleanPropId = (proposalId || '').toString().trim();
    const cleanComm = (commNum || '').toString().trim();
    const hasValidComm = Boolean(cleanComm && cleanComm !== 'N/A' && cleanComm !== '—');
    if (!cleanPropId && !hasValidComm) {
      return res.status(400).json({ success: false, error: 'Provide proposalId or commNum' });
    }

    const db = admin.firestore();
    let query = db.collection('submissions');

    if (cleanPropId && hasValidComm) {
      query = query.where(admin.firestore.Filter.or(
        admin.firestore.Filter.where('proposalId', '==', cleanPropId),
        admin.firestore.Filter.where('commissionNumber', '==', cleanComm)
      ));
    } else if (cleanPropId) {
      query = query.where('proposalId', '==', cleanPropId);
    } else {
      query = query.where('commissionNumber', '==', cleanComm);
    }

    const snapshot = await query.get();
    const forms = snapshot.docs.map(doc => {
      const data = doc.data();
      const isImportedPdf = Boolean(data.isImportedPdf || data.source === 'imported_pdf');
      return {
        id: doc.id,
        formType: data.formType,
        storyTitle: data.storyName || data.storyTitle || '',
        commissionNumber: data.commissionNumber || 'N/A',
        contributorName: data.fullName || data.contributorName || data.ownerName || data.travelerName || 'Contributor',
        producerName: data.producerName || '',
        status: isImportedPdf ? 'APPROVED' : (data.status || 'pending'),
        isImportedPdf,
        notes: data.notes || '',
        originalFilename: data.originalFilename || (data.files && data.files[0] ? data.files[0].filename : ''),
        submittedAt: data.submittedAt || null,
        completedAt: data.completedAt || data.countersignedAt || null,
        files: (data.files || []).map(f => ({
          filename: f.filename,
          fieldname: f.fieldname,
          storagePath: f.storagePath
        }))
      };
    });

    forms.sort((a, b) => {
      const tA = a.submittedAt ? (a.submittedAt._seconds || 0) : 0;
      const tB = b.submittedAt ? (b.submittedAt._seconds || 0) : 0;
      return tB - tA;
    });

    res.json({ success: true, forms });
  } catch (error) {
    console.error('Error fetching proposal legal forms:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

app.get('/api/legal-forms/stories/search', async (req, res) => {
  try {
    const q = String(req.query.q || '').trim().toLowerCase();
    const role = (req.user && req.user.role) || 'producer';
    const isAdmin = ['super-admin', 'admin', 'editorial-production', 'editorial'].includes(role);
    const snap = await admin.firestore().collection('proposals').get();
    const stories = [];
    snap.docs.forEach(doc => {
      const d = doc.data();
      const statusRaw = String(d.status || 'pending').toLowerCase().trim();
      if (statusRaw === 'rejected' || statusRaw === 'decommissioned' || statusRaw === 'deleted') return;
      if (!isAdmin && req.user) {
        const uEmail = (req.user.email || '').toLowerCase();
        const matchesOwner = d.submittedBy === req.user.uid || (d.submittedByEmail || '').toLowerCase() === uEmail || (d.producerEmail || '').toLowerCase() === uEmail;
        if (!matchesOwner) return;
      }
      const title = String(d.story_title || d.storyTitle || d.title || 'Untitled Story').trim();
      const comm = String(d.commissionNumber || d.commNum || '').trim();
      const prodName = (d.submittedByName && d.submittedBySurname)
        ? `${d.submittedByName} ${d.submittedBySurname}`.trim()
        : String(d.historicalSubmitterName || d.producerName || d.producer || '').trim();
      stories.push({
        id: doc.id,
        proposalId: doc.id,
        storyTitle: title,
        commissionNumber: comm === '—' || comm === 'N/A' ? '' : comm,
        producerName: prodName,
        status: statusRaw
      });
    });
    const tokens = q ? q.split(/\s+/).filter(Boolean) : [];
    const matched = tokens.length === 0 ? stories : stories.filter(s => {
      const hay = `${s.commissionNumber} ${s.storyTitle} ${s.producerName}`.toLowerCase();
      return tokens.every(tok => hay.includes(tok));
    });
    res.json({ success: true, stories: matched.slice(0, 30) });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

app.post('/api/import-signed-legal-pdf', async (req, res) => {
  try {
    const { fields, file } = await parseMultipart(req);
    if (!file || !file.buffer) {
      return res.status(400).json({ success: false, error: 'Please select a signed PDF file to import.' });
    }
    const formType = String(fields.formType || 'participant_release').trim().toLowerCase();
    const proposalId = String(fields.proposalId || '').trim();
    let commissionNumber = String(fields.commissionNumber || '').trim();
    let storyTitle = String(fields.storyTitle || fields.storyName || '').trim();
    let producerName = String(fields.producerName || '').trim();

    if (proposalId) {
      const propDoc = await admin.firestore().collection('proposals').doc(proposalId).get();
      if (propDoc.exists) {
        const pd = propDoc.data();
        if (!storyTitle) storyTitle = String(pd.story_title || pd.storyTitle || '').trim();
        if (!commissionNumber && pd.commissionNumber) commissionNumber = String(pd.commissionNumber).trim();
        if (!producerName) producerName = String(pd.producerName || pd.submittedByName || '').trim();
      }
    }

    const origName = (file.filename || 'Signed_Form.pdf').trim();
    const safeFileName = `Executed_${origName.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
    const contributorName = String(fields.contributorName || fields.fullName || origName.replace(/\.pdf$/i, '')).trim();
    const dbResult = await saveSubmission(req, formType, safeFileName, file, {
      proposalId: proposalId || null,
      projectId: proposalId || null,
      storyTitle: storyTitle || 'Story',
      storyName: storyTitle || 'Story',
      commissionNumber: commissionNumber || 'N/A',
      producerName,
      fullName: contributorName,
      contributorName,
      notes: String(fields.notes || '').trim(),
      originalFilename: origName,
      isImportedPdf: true,
      source: 'imported_pdf',
      status: 'APPROVED'
    });
    res.json({ success: true, id: dbResult.firestoreDocId, firestoreDocId: dbResult.firestoreDocId, proposalId, commissionNumber, storyTitle, formType, contributorName });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

app.post('/api/link-legal-form-to-story', express.json(), async (req, res) => {
  try {
    const { submissionId, proposalId } = req.body || {};
    if (!submissionId || !proposalId) {
      return res.status(400).json({ success: false, error: 'submissionId and proposalId are required.' });
    }
    const db = admin.firestore();
    const propDoc = await db.collection('proposals').doc(proposalId).get();
    if (!propDoc.exists) return res.status(404).json({ success: false, error: 'Target story not found.' });
    const pd = propDoc.data();
    const storyTitle = String(pd.story_title || pd.storyTitle || '').trim();
    const commissionNumber = String(pd.commissionNumber || '').trim();
    const payload = { proposalId, projectId: proposalId };
    if (storyTitle) { payload.storyTitle = storyTitle; payload.storyName = storyTitle; }
    if (commissionNumber) payload.commissionNumber = commissionNumber;
    await db.collection('submissions').doc(submissionId).set(payload, { merge: true });
    res.json({ success: true, submissionId, proposalId, storyTitle, commissionNumber: commissionNumber || 'N/A' });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// =========================================================================
// DEDICATED EDITORIAL CONTACTS DIRECTORY
// Access Strictly Restricted to: Lezanne, Laura, Stenette, and Ofentse
// =========================================================================
const CONTACTS_DIRECTORY_AUTHORIZED_EMAILS = [
  'lezanne@carteblanche.co.za',
  'laura@carteblanche.co.za',
  'laura@combinedartists.co.za',
  'stenette@carteblanche.co.za',
  'ofentse@combinedartists.co.za',
  'ofentse@carteblanche.co.za'
];

function checkContactsAuthorized(req) {
  const email = (req.user && req.user.email ? req.user.email.toLowerCase().trim() : '');
  return Boolean(email && CONTACTS_DIRECTORY_AUTHORIZED_EMAILS.includes(email));
}

let _cachedStoriesList = null;
let _cachedStoriesTime = 0;
const STORIES_CACHE_TTL_MS = 10 * 60 * 1000;

async function getCachedStoriesList() {
  const now = Date.now();
  if (_cachedStoriesList && (now - _cachedStoriesTime < STORIES_CACHE_TTL_MS)) {
    return _cachedStoriesList;
  }

  const snap = await admin.firestore().collection('proposals')
    .select('story_title', 'storyTitle', 'title', 'commissionNumber', 'commNum', 'producerName', 'producer', 'year', 'createdAt')
    .get();

  _cachedStoriesList = snap.docs.map(doc => {
    const d = doc.data();
    const title = (d.story_title || d.storyTitle || d.title || '').trim();
    const comm = String(d.commissionNumber || d.commNum || '').trim();
    const producer = (d.producerName || d.producer || '').trim();
    const year = d.year || (d.createdAt?._seconds ? new Date(d.createdAt._seconds * 1000).getFullYear() : (d.createdAt ? new Date(d.createdAt).getFullYear() : ''));
    return {
      proposalId: doc.id,
      storyTitle: title,
      commissionNumber: comm,
      producerName: producer,
      year: year ? String(year) : ''
    };
  }).filter(s => s.storyTitle || s.commissionNumber);

  _cachedStoriesTime = now;
  return _cachedStoriesList;
}

async function syncContactToProposals(contactData, stories) {
  if (!Array.isArray(stories) || stories.length === 0) return;
  for (const story of stories) {
    if (!story.proposalId) continue;
    try {
      const propRef = admin.firestore().collection('proposals').doc(story.proposalId);
      const propSnap = await propRef.get();
      if (!propSnap.exists) continue;
      const propData = propSnap.data();

      const isExpert = contactData.type === 'expert';
      const arrayField = isExpert ? 'experts' : 'caseStudies';
      let list = propData[arrayField] || [];
      if (typeof list === 'string') list = [];
      if (!Array.isArray(list)) list = [];

      const fullName = (contactData.fullName || `${contactData.name || ''} ${contactData.surname || ''}`).trim();
      const alreadyInList = list.some(item => {
        if (!item) return false;
        const itemName = typeof item === 'string' ? item : `${item.name || ''} ${item.surname || ''}`.trim();
        return itemName.toLowerCase() === fullName.toLowerCase();
      });

      if (!alreadyInList) {
        list.push({
          name: contactData.name || '',
          surname: contactData.surname || '',
          role: contactData.role || (isExpert ? 'Expert' : 'Case Study'),
          phone: contactData.phone || '',
          email: contactData.email || '',
          confidential: !!contactData.confidential
        });
        await propRef.update({ [arrayField]: list });
      }
    } catch (err) {
      console.warn(`[CONTACTS] Failed to sync contact to proposal ${story.proposalId}:`, err.message);
    }
  }
}

app.get('/api/contacts/stories/search', async (req, res) => {
  try {
    if (!checkContactsAuthorized(req)) {
      return res.status(403).json({ success: false, error: 'Access denied.' });
    }

    const q = String(req.query.q || '').trim().toLowerCase();
    const allStories = await getCachedStoriesList();

    if (!q) {
      return res.json({ success: true, stories: allStories.slice(0, 15) });
    }

    const matches = allStories.filter(s => {
      const comm = s.commissionNumber.toLowerCase();
      const title = s.storyTitle.toLowerCase();
      const prod = s.producerName.toLowerCase();
      return comm.includes(q) || title.includes(q) || prod.includes(q);
    }).sort((a, b) => {
      const aComm = a.commissionNumber.toLowerCase();
      const bComm = b.commissionNumber.toLowerCase();
      if (aComm === q) return -1;
      if (bComm === q) return 1;
      if (aComm.startsWith(q) && !bComm.startsWith(q)) return -1;
      if (!aComm.startsWith(q) && bComm.startsWith(q)) return 1;
      const aTitle = a.storyTitle.toLowerCase();
      const bTitle = b.storyTitle.toLowerCase();
      if (aTitle.startsWith(q) && !bTitle.startsWith(q)) return -1;
      if (!aTitle.startsWith(q) && bTitle.startsWith(q)) return 1;
      return a.storyTitle.localeCompare(b.storyTitle);
    }).slice(0, 20);

    res.json({ success: true, stories: matches });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

app.get('/api/contacts', async (req, res) => {
  try {
    if (!checkContactsAuthorized(req)) {
      return res.status(403).json({
        success: false,
        error: 'Access denied: The Contacts Directory is strictly restricted to Lezanne, Laura, Stenette, and Ofentse.'
      });
    }
    const snapshot = await admin.firestore().collection('contacts').get();
    const contacts = snapshot.docs.map(d => ({ id: d.id, ...d.data() }));
    res.json({ success: true, contacts });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

app.post('/api/contacts', express.json(), async (req, res) => {
  try {
    if (!checkContactsAuthorized(req)) {
      return res.status(403).json({ success: false, error: 'Access denied.' });
    }
    const { name = '', surname = '', type = 'expert', role = '', organization = '', phone = '', email = '', notes = '', confidential = false, stories = [] } = req.body;
    const fullName = `${name} ${surname}`.trim() || name;
    const docRef = await admin.firestore().collection('contacts').add({
      name: name.trim(),
      surname: surname.trim(),
      fullName,
      type,
      role: role.trim(),
      organization: organization.trim(),
      phone: phone.trim(),
      email: email.trim(),
      notes: notes.trim(),
      confidential: !!confidential,
      hasSignedRelease: false,
      stories: Array.isArray(stories) ? stories : [],
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      createdBy: req.user.email
    });
    if (Array.isArray(stories) && stories.length > 0) {
      syncContactToProposals({ name, surname, fullName, type, role, phone, email, confidential }, stories);
    }
    res.json({ success: true, id: docRef.id });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

app.put('/api/contacts/:id', express.json(), async (req, res) => {
  try {
    if (!checkContactsAuthorized(req)) return res.status(403).json({ success: false, error: 'Access denied.' });
    const { id } = req.params;
    const updates = { ...req.body, updatedAt: admin.firestore.FieldValue.serverTimestamp(), updatedBy: req.user.email };
    await admin.firestore().collection('contacts').doc(id).set(updates, { merge: true });
    if (Array.isArray(req.body.stories) && req.body.stories.length > 0) {
      syncContactToProposals({ id, ...updates }, req.body.stories);
    }
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

app.delete('/api/contacts/:id', async (req, res) => {
  try {
    if (!checkContactsAuthorized(req)) return res.status(403).json({ success: false, error: 'Access denied.' });
    await admin.firestore().collection('contacts').doc(req.params.id).delete();
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

app.post('/api/contacts/harvest', async (req, res) => {
  try {
    if (!checkContactsAuthorized(req)) {
      return res.status(403).json({
        success: false,
        error: 'Access denied: The Contacts Directory is strictly restricted to Lezanne, Laura, Stenette, and Ofentse.'
      });
    }
    const harvestScript = require('../scripts/harvest_contacts.js');
    res.json({ success: true, message: 'Harvest completed' });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// Global Error Handler for JSON responses
app.use((err, req, res, next) => {
  console.error('SERVER ERROR:', err);
  res.status(err.status || 500).json({
    success: false,
    error: err.message || 'Internal Server Error',
    stack: err.stack
  });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Backend server running on http://localhost:${PORT}`);
});
