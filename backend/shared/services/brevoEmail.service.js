const axios = require('axios');
require('dotenv').config();

const BREVO_API_KEY = process.env.BREVO_API_KEY;
const BREVO_API_URL = 'https://api.brevo.com/v3/smtp/email';
const BREVO_SENDER_EMAIL = process.env.BREVO_SENDER_EMAIL;
const BREVO_SENDER_NAME = process.env.BREVO_SENDER_NAME || 'HRMS Support';

if (!BREVO_API_KEY || !BREVO_SENDER_EMAIL) {
    console.warn(
        '[BrevoEmail] Missing BREVO_API_KEY or BREVO_SENDER_EMAIL. Email sending will fail until the environment variables are set.'
    );
}

const sendEmailViaBrevo = async ({
    to,
    subject,
    htmlContent,
    textContent,
    replyTo,
}) => {
    if (!BREVO_API_KEY) {
        throw new Error('Brevo API key is not configured');
    }

    if (!BREVO_SENDER_EMAIL) {
        throw new Error('Brevo sender email is not configured');
    }

    if (!to || (!Array.isArray(to) && !to.trim())) {
        throw new Error('Recipient email is required');
    }

    if (!subject || !subject.trim()) {
        throw new Error('Email subject is required');
    }

    if (!htmlContent && !textContent) {
        throw new Error('Email content (HTML or text) is required');
    }

    const recipients = Array.isArray(to) ? to : [to];
    const toArray = recipients.map((email) => ({ email: email.trim() }));

    const payload = {
        sender: {
            name: BREVO_SENDER_NAME,
            email: BREVO_SENDER_EMAIL,
        },
        to: toArray,
        subject: subject.trim(),
        htmlContent: htmlContent || textContent,
        ...(textContent && { textContent }),
        ...(replyTo && {
            replyTo: {
                email: replyTo.email || BREVO_SENDER_EMAIL,
                name: replyTo.name || BREVO_SENDER_NAME,
            },
        }),
    };

    try {
        const response = await axios.post(BREVO_API_URL, payload, {
            headers: {
                'api-key': BREVO_API_KEY,
                'Content-Type': 'application/json',
            },
            timeout: 30000,
        });

        return {
            success: true,
            messageId: response.data?.messageId,
            response: response.data,
        };
    } catch (error) {
        console.error('[BrevoEmail] Error sending email:', error.response?.data || error.message);
        throw new Error(
            error.response?.data?.message || error.message || 'Failed to send email via Brevo'
        );
    }
};

const sendTemplateEmailViaBrevo = async ({ to, templateId, params = {} }) => {
    if (!BREVO_API_KEY) {
        throw new Error('Brevo API key is not configured');
    }

    if (!BREVO_SENDER_EMAIL) {
        throw new Error('Brevo sender email is not configured');
    }

    if (!to || (!Array.isArray(to) && !to.trim())) {
        throw new Error('Recipient email is required');
    }

    if (!templateId) {
        throw new Error('Template ID is required');
    }

    const recipients = Array.isArray(to) ? to : [to];
    const toArray = recipients.map((email) => ({ email: email.trim() }));

    const payload = {
        to: toArray,
        templateId: Number(templateId),
        params,
    };

    try {
        const response = await axios.post(BREVO_API_URL, payload, {
            headers: {
                'api-key': BREVO_API_KEY,
                'Content-Type': 'application/json',
            },
            timeout: 30000,
        });

        return {
            success: true,
            messageId: response.data?.messageId,
            response: response.data,
        };
    } catch (error) {
        console.error('[BrevoEmail] Error sending template email:', error.response?.data || error.message);
        throw new Error(
            error.response?.data?.message || error.message || 'Failed to send template email via Brevo'
        );
    }
};

module.exports = {
    sendEmailViaBrevo,
    sendTemplateEmailViaBrevo,
};
