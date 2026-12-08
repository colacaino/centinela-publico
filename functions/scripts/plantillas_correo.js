"use strict";

// Plantillas HTML de los correos de Firebase Auth (verificación y contraseña) con la marca de
// CENTINELA. Uso:
//   node scripts/plantillas_correo.js --vista=<carpeta>     escribe las vistas previas en HTML
//   node scripts/plantillas_correo.js --aplicar --confirm=centinela-inacap
// El correo de contraseña sirve para la invitación y para «¿Olvidaste tu contraseña?».
// Firebase reemplaza %LINK% y %EMAIL%. Todo va con estilos en línea y tablas, sin imágenes,
// para que se vea igual en Gmail, Outlook y el correo del teléfono.

const fs = require("node:fs");
const path = require("node:path");

const COLOR = Object.freeze({pizarra: "#1E2A3A", tiza: "#F2F4F6", rojo: "#C8102E", texto: "#1E2A3A", suave: "#5A6676", borde: "#DDE2E8"});
const FONT = "'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
const SENDER_NAME = "CENTINELA";

function layout({preheader, title, intro, button, notes}) {
  const paragraphs = intro.map((text) => `<p style="margin:0 0 16px;font-size:16px;line-height:24px;color:${COLOR.texto};">${text}</p>`).join("");
  const small = notes.map((text) => `<p style="margin:0 0 10px;font-size:13px;line-height:20px;color:${COLOR.suave};">${text}</p>`).join("");
  return `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${title}</title></head>
<body style="margin:0;padding:0;background:${COLOR.tiza};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${preheader}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${COLOR.tiza};">
<tr><td align="center" style="padding:32px 16px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;background:#FFFFFF;border:1px solid ${COLOR.borde};border-radius:12px;overflow:hidden;font-family:${FONT};">
<tr><td style="background:${COLOR.pizarra};padding:20px 32px;">
<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
<td style="width:28px;height:28px;border-radius:14px;background:#5A2A36;text-align:center;vertical-align:middle;"><span style="display:inline-block;width:14px;height:14px;border-radius:7px;background:${COLOR.rojo};vertical-align:middle;line-height:14px;">&nbsp;</span></td>
<td style="padding-left:12px;font-family:${FONT};font-size:20px;font-weight:700;letter-spacing:.3px;color:#FFFFFF;">Centinela</td>
</tr></table>
</td></tr>
<tr><td style="height:4px;background:${COLOR.rojo};font-size:0;line-height:0;">&nbsp;</td></tr>
<tr><td style="padding:32px 32px 8px;">
<h1 style="margin:0 0 20px;font-family:${FONT};font-size:24px;line-height:30px;font-weight:700;color:${COLOR.texto};">${title}</h1>
${paragraphs}
<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 24px;"><tr>
<td style="border-radius:8px;background:${COLOR.rojo};"><a href="%LINK%" style="display:inline-block;padding:14px 28px;font-family:${FONT};font-size:16px;font-weight:700;color:#FFFFFF;text-decoration:none;border-radius:8px;">${button}</a></td>
</tr></table>
${small}
<p style="margin:16px 0 0;font-size:13px;line-height:20px;color:${COLOR.suave};">Si el botón no funciona, copia este enlace en el navegador:</p>
<p style="margin:4px 0 24px;font-size:13px;line-height:20px;word-break:break-all;"><a href="%LINK%" style="color:${COLOR.rojo};">%LINK%</a></p>
</td></tr>
<tr><td style="padding:20px 32px;border-top:1px solid ${COLOR.borde};background:#FAFBFC;">
<p style="margin:0;font-size:12px;line-height:18px;color:${COLOR.suave};">CENTINELA es el sistema de alertas internas para los simulacros de emergencia de tu establecimiento. Este correo se envió a %EMAIL% y es automático: no lo respondas.</p>
</td></tr>
</table>
</td></tr></table>
</body></html>`;
}

const TEMPLATES = Object.freeze({
  resetPasswordTemplate: {
    subject: "Crea o cambia tu contraseña de CENTINELA",
    body: layout({
      preheader: "Usa este enlace para crear o cambiar tu contraseña. Vence en 1 hora.",
      title: "Crea o cambia tu contraseña",
      intro: [
        "Hola:",
        "Recibimos una solicitud para crear o cambiar la contraseña de tu cuenta <strong>%EMAIL%</strong> en CENTINELA. Si te invitaron recién, este es el paso para activar tu cuenta.",
      ],
      button: "Elegir mi contraseña",
      notes: [
        "El enlace vence en 1 hora y sirve una sola vez.",
        "Si no esperabas este correo, ignóralo: tu cuenta no cambia.",
      ],
    }),
  },
  verifyEmailTemplate: {
    subject: "Verifica tu correo en CENTINELA",
    body: layout({
      preheader: "Confirma tu correo para empezar a usar CENTINELA.",
      title: "Verifica tu correo",
      intro: [
        "Hola:",
        "Para usar CENTINELA necesitamos confirmar que <strong>%EMAIL%</strong> es tu correo. Así las alertas y los avisos llegan a la persona correcta.",
      ],
      button: "Verificar mi correo",
      notes: [
        "Después vuelve a la app o al panel y toca «Ya verifiqué».",
        "Si no creaste una cuenta en CENTINELA, ignora este correo.",
      ],
    }),
  },
});

function readArgs(argv) {
  return new Map(argv.map((arg) => {
    const [key, ...rest] = arg.replace(/^--/, "").split("=");
    return [key, rest.length ? rest.join("=") : true];
  }));
}

async function apply(projectId, fields = ["senderDisplayName", "subject", "body", "bodyFormat"]) {
  const {firebaseCliCredential} = require("./firebase_cli_credential");
  const {access_token: token} = await firebaseCliCredential(projectId).getAccessToken();
  const sendEmail = {};
  const mask = [];
  for (const [key, template] of Object.entries(TEMPLATES)) {
    const full = {senderDisplayName: SENDER_NAME, subject: template.subject, body: template.body, bodyFormat: "HTML"};
    sendEmail[key] = Object.fromEntries(fields.map((field) => [field, full[field]]));
    for (const field of fields) mask.push(`notification.sendEmail.${key}.${field}`);
  }
  const url = `https://identitytoolkit.googleapis.com/admin/v2/projects/${projectId}/config?updateMask=${encodeURIComponent(mask.join(","))}`;
  const response = await fetch(url, {
    method: "PATCH",
    headers: {"Authorization": `Bearer ${token}`, "x-goog-user-project": projectId, "Content-Type": "application/json"},
    body: JSON.stringify({notification: {sendEmail}}),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(JSON.stringify(result.error || result));
  const stored = result.notification.sendEmail;
  return Object.fromEntries(Object.keys(TEMPLATES).map((key) => [key, {
    subject: stored[key].subject, senderDisplayName: stored[key].senderDisplayName,
    bodyFormat: stored[key].bodyFormat || null, html: Boolean(stored[key].body && stored[key].body.includes("Centinela")),
  }]));
}

async function main() {
  const args = readArgs(process.argv.slice(2));
  if (args.get("vista")) {
    const dir = String(args.get("vista"));
    fs.mkdirSync(dir, {recursive: true});
    for (const [key, template] of Object.entries(TEMPLATES)) {
      const html = template.body.replaceAll("%LINK%", "https://centinela-inacap.firebaseapp.com/__/auth/action?mode=ejemplo").replaceAll("%EMAIL%", "docente@liceo.cl");
      fs.writeFileSync(path.join(dir, `${key}.html`), html);
    }
    console.log(`Vistas previas en ${dir}`);
    return;
  }
  if (args.get("aplicar")) {
    const {assertProjectId, AUTHORIZED_PROJECT_ID} = require("./project_guard");
    const projectId = assertProjectId(String(args.get("project") || AUTHORIZED_PROJECT_ID));
    if (args.get("confirm") !== AUTHORIZED_PROJECT_ID) throw new Error(`Uso: --aplicar --confirm=${AUTHORIZED_PROJECT_ID}`);
    // Con el servidor de correo de Firebase no se puede cambiar el cuerpo (antispam):
    // --solo-asunto aplica solo el remitente y el asunto.
    const fields = args.get("solo-asunto") ? ["senderDisplayName", "subject"] : undefined;
    console.log(JSON.stringify(await apply(projectId, fields), null, 2));
    return;
  }
  throw new Error("Uso: --vista=<carpeta> | --aplicar --confirm=centinela-inacap");
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}

module.exports = {TEMPLATES, layout};
