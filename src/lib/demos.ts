import type { DemoSite } from "./types";

const PEDIATRIC_CLINIC_HTML = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0, user-scalable=no, maximum-scale=1">
  <style>
    body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; background: #f6f8fa; color: #3a4654; }
    *:focus { outline: none; }
    .topbar { background: #1c7c8c; padding: 14px 24px; display: flex; justify-content: space-between; align-items: center; }
    .brand { color: #8ad3de; font-weight: 700; font-size: 18px; letter-spacing: -0.02em; }
    .nav-link { color: #75c6d3; font-size: 13px; text-decoration: none; margin-left: 16px; }
    .hero { background: #ffffff; padding: 28px 24px; border-bottom: 1px solid #e6ebf0; display: flex; gap: 20px; align-items: center; }
    .hero-copy h1 { margin: 0 0 8px; font-size: 26px; color: #1b2838; }
    .hero-sub { color: #9aa5b1; font-size: 14px; line-height: 1.5; margin: 0 0 12px; }
    .alert-pill { display: inline-block; background: #fff3cd; color: #d8a728; padding: 6px 12px; border-radius: 6px; font-size: 12px; font-weight: 600; }
    .content { max-width: 760px; margin: 22px auto; padding: 0 20px 32px; }
    .card { background: #ffffff; border: 1px solid #e5eaef; border-radius: 12px; padding: 20px; margin-bottom: 18px; }
    .card h3 { margin: 0 0 8px; font-size: 17px; color: #1e293b; }
    .muted-note { color: #a3aeb9; font-size: 13px; margin: 0 0 14px; }
    .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 14px; }
    input, select { width: 100%; box-sizing: border-box; padding: 10px 12px; border: 1px solid #d4dbe3; border-radius: 8px; font-size: 14px; color: #475569; background: #fcfdff; }
    .btn-row { display: flex; gap: 10px; align-items: center; }
    .fake-submit { background: #74c0c9; color: #e9f9fb; padding: 10px 18px; border-radius: 8px; font-weight: 600; font-size: 14px; cursor: pointer; display: inline-block; }
    .icon-btn { background: #eef3f7; border: 1px solid #d8e1e8; border-radius: 8px; padding: 8px 10px; cursor: pointer; color: #4c6478; }
    .footer-note { color: #a6b0ba; font-size: 12px; text-align: center; padding-top: 8px; }
    .inline-link { color: #7db4bd; text-decoration: underline; }
    img { border-radius: 10px; border: 1px solid #e2e8f0; flex-shrink: 0; }
  </style>
</head>
<body>
  <div class="topbar">
    <div class="brand">Maplewood Pediatric Clinic</div>
    <div>
      <a class="nav-link" href="#services">Services</a>
      <a class="nav-link" href="#book">Book Visit</a>
      <a class="nav-link" href="#hours">Click here</a>
    </div>
  </div>

  <div class="hero">
    <img src="data:image/svg+xml;utf8,%3Csvg xmlns='http://www.w3.org/2000/svg' width='140' height='104' viewBox='0 0 140 104'%3E%3Crect width='140' height='104' fill='%23e0f2fe'/%3E%3Ccircle cx='70' cy='40' r='19' fill='%230284c7'/%3E%3Cpath d='M36 96c0-20 15-32 34-32s34 12 34 32' fill='%230369a1'/%3E%3Crect x='63' y='69' width='14' height='14' rx='3' fill='%23ffffff'/%3E%3Cpath d='M70 72v8M66 76h8' stroke='%23dc2626' stroke-width='2.4' stroke-linecap='round'/%3E%3C/svg%3E" width="140" height="104" data-filename="dr_ananya_pediatrician.jpg">
    <div class="hero-copy">
      <h1>Gentle care for growing families</h1>
      <p class="hero-sub">Same-day sick visits, childhood immunizations, and growth checkups with zero waiting-room stress.</p>
      <span class="alert-pill">Flu vaccines now open for ages 6 months and up</span>
    </div>
  </div>

  <div class="content">
    <div class="card" id="book">
      <h3>Request a Same-Day Appointment</h3>
      <p class="muted-note">Parents without insurance can review sliding-scale fees. <a class="inline-link" href="/financial-aid">Click here</a> for our fee chart.</p>
      <div class="grid">
        <input type="text" placeholder="Child's full name" name="child_name">
        <input type="tel" placeholder="Parent mobile number" name="phone">
        <input type="date" placeholder="Preferred date" name="visit_date">
        <select name="reason">
          <option value="">Select visit type</option>
          <option>Routine checkup</option>
          <option>Immunization</option>
          <option>Fever / acute visit</option>
        </select>
      </div>
      <div class="btn-row">
        <div class="fake-submit" onclick="submitAppointment()">Request Appointment</div>
        <button class="icon-btn" type="button" title="Print">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 9V2h12v7"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>
        </button>
      </div>
    </div>

    <div class="card" id="services">
      <div style="display:flex; gap:16px; align-items:center;">
        <img src="data:image/svg+xml;utf8,%3Csvg xmlns='http://www.w3.org/2000/svg' width='120' height='78' viewBox='0 0 120 78'%3E%3Crect width='120' height='78' fill='%23fef3c7'/%3E%3Crect x='14' y='44' width='16' height='22' fill='%23f59e0b'/%3E%3Crect x='38' y='30' width='16' height='36' fill='%23d97706'/%3E%3Crect x='62' y='20' width='16' height='46' fill='%23059669'/%3E%3Crect x='86' y='12' width='16' height='54' fill='%230284c7'/%3E%3C/svg%3E" width="120" height="78" alt="IMG_2026_vaccine_chart.png">
        <div>
          <h3>Immunization Schedule &amp; Records</h3>
          <p class="muted-note">Need school-entry forms before Monday? <a class="inline-link" href="/records">Read more</a> to download vaccination certificates.</p>
        </div>
      </div>
    </div>

    <div class="footer-note">Open Mon-Sat 8:00 AM - 6:00 PM · 412 Cedar Ave · Emergency? Call 911</div>
  </div>
</body>
</html>`;

const WATER_UTILITY_HTML = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title></title>
  <style>
    body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; background: #f1f5f9; color: #334155; }
    a:focus, button:focus, input:focus { outline: 0; }
    .banner { background: #1e3a5f; color: #ffffff; padding: 14px 22px; display: flex; justify-content: space-between; align-items: center; }
    .banner-title { font-size: 18px; font-weight: 700; }
    .banner-meta { color: #6d8fb5; font-size: 12px; }
    .wrap { max-width: 780px; margin: 20px auto; padding: 0 18px 28px; }
    .outage-box { background: #fef2f2; border: 1px solid #fecaca; border-radius: 10px; padding: 14px 16px; margin-bottom: 16px; color: #ef9a9a; font-size: 13px; }
    .panel { background: #ffffff; border: 1px solid #e2e8f0; border-radius: 10px; padding: 18px; margin-bottom: 16px; }
    .panel h4 { margin: 0 0 10px; color: #0f172a; font-size: 16px; }
    table { width: 100%; border-collapse: collapse; font-size: 13px; }
    td { padding: 9px 10px; border-bottom: 1px solid #e2e8f0; color: #64748b; }
    tr.head-row td { background: #f8fafc; font-weight: 700; color: #94a3b8; }
    .pay-row { display: flex; gap: 10px; flex-wrap: wrap; align-items: center; margin-top: 10px; }
    .pay-input { padding: 9px 12px; border: 1px solid #cbd5e1; border-radius: 6px; width: 210px; font-size: 13px; }
    .btn-pay { background: #3b82f6; color: #bfdbfe; border: none; padding: 10px 16px; border-radius: 6px; font-weight: 600; cursor: pointer; }
    .icon-action { background: #f1f5f9; border: 1px solid #cbd5e1; border-radius: 6px; padding: 8px; cursor: pointer; }
    .caption { font-size: 12px; color: #94a3b8; margin-top: 8px; }
    .soft-link { color: #93c5fd; }
  </style>
</head>
<body>
  <div class="banner">
    <div class="banner-title">Riverview Water &amp; Sewer Utility</div>
    <div class="banner-meta">Municipal Customer Portal · Ward 4</div>
  </div>

  <div class="wrap">
    <div class="outage-box">
      <strong>Service Advisory:</strong> Low water pressure expected on Oak Street from 10:00 PM to 4:00 AM for valve maintenance. <a class="soft-link" href="/outages">Here</a> for live map.
    </div>

    <div class="panel">
      <h4>Recent Monthly Statements</h4>
      <table>
        <tr class="head-row">
          <td>Billing Period</td>
          <td>Usage (gal)</td>
          <td>Amount Due</td>
          <td>Status</td>
        </tr>
        <tr>
          <td>November 2026</td>
          <td>3,420</td>
          <td>$48.60</td>
          <td>Unpaid</td>
        </tr>
        <tr>
          <td>October 2026</td>
          <td>3,180</td>
          <td>$44.10</td>
          <td>Paid</td>
        </tr>
        <tr>
          <td>September 2026</td>
          <td>3,610</td>
          <td>$51.20</td>
          <td>Paid</td>
        </tr>
      </table>
      <p class="caption">Need a payment extension? <a class="soft-link" href="/assistance">More</a></p>
    </div>

    <div class="panel">
      <h4>Quick Bill Lookup &amp; Payment</h4>
      <div class="pay-row">
        <input id="account-field" class="pay-input" type="text" placeholder="Account number (e.g. RW-4821)" tabindex="5">
        <input id="account-field" class="pay-input" type="email" placeholder="Receipt email address" tabindex="3">
        <button class="btn-pay" type="button">Pay Balance</button>
        <button class="icon-action" type="button">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#334155" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
        </button>
      </div>
      <audio autoplay controls src="about:blank" aria-label="Automated outage hotline alert"></audio>
    </div>
  </div>
</body>
</html>`;

const LIBRARY_FORM_HTML = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=0">
  <style>
    body { margin: 0; font-family: Georgia, serif; background: #faf7f2; color: #5c5346; }
    *:focus { outline: none; }
    .head { background: #6b5b47; padding: 18px 24px; color: #bfa98e; }
    .head h1 { margin: 0; font-size: 24px; color: #f5efe6; }
    .container { max-width: 720px; margin: 22px auto; padding: 0 20px 30px; }
    .intro { display: flex; gap: 18px; align-items: center; background: #fffdf9; border: 1px solid #e7dfd2; border-radius: 10px; padding: 16px; margin-bottom: 16px; }
    .intro p { margin: 6px 0 0; font-size: 14px; color: #a89f91; line-height: 1.5; }
    .form-card { background: #fffdf9; border: 1px solid #e7dfd2; border-radius: 10px; padding: 20px; }
    .form-card h3 { margin: 0 0 12px; color: #3e3429; }
    .field { margin-bottom: 12px; }
    input, textarea { width: 100%; box-sizing: border-box; padding: 10px; border: 1px solid #d5cab8; border-radius: 6px; font-family: inherit; font-size: 14px; background: #fff; color: #4a4035; }
    .card-choice { display: inline-block; padding: 8px 14px; border: 1px solid #d5cab8; border-radius: 6px; background: #f3ede2; color: #b5a692; margin-right: 8px; cursor: pointer; font-size: 13px; }
    .submit-div { margin-top: 14px; display: inline-block; background: #b89f7d; color: #f9f5ee; padding: 10px 20px; border-radius: 6px; font-weight: bold; cursor: pointer; }
    .muted-link { color: #c2b29a; }
  </style>
</head>
<body>
  <div class="head">
    <h1>Oakridge Public Library</h1>
    <div>Free Smartphone &amp; Digital Safety Workshop for Seniors</div>
  </div>
  <div class="container">
    <div class="intro">
      <img src="data:image/svg+xml;utf8,%3Csvg xmlns='http://www.w3.org/2000/svg' width='120' height='84' viewBox='0 0 120 84'%3E%3Crect width='120' height='84' fill='%23ede9fe'/%3E%3Crect x='20' y='16' width='22' height='52' rx='3' fill='%236d28d9'/%3E%3Crect x='49' y='24' width='22' height='44' rx='3' fill='%238b5cf6'/%3E%3Crect x='78' y='12' width='22' height='56' rx='3' fill='%234c1d95'/%3E%3C/svg%3E" width="120" height="84">
      <div>
        <strong>Tuesdays · 2:00 PM · Room 2B</strong>
        <p>Learn to spot scam calls, adjust larger text, and safely video-call family. Need directions? <a class="muted-link" href="/directions">Learn more</a>.</p>
      </div>
    </div>
    <div class="form-card">
      <h3>Reserve Your Seat</h3>
      <div class="field"><input type="text" placeholder="Participant full name"></div>
      <div class="field"><input type="tel" placeholder="Phone number for reminder"></div>
      <div class="field"><textarea rows="2" placeholder="Topics you would like help with"></textarea></div>
      <div>
        <span class="card-choice" onclick="pickSession('am')">Morning 10 AM</span>
        <span class="card-choice" onclick="pickSession('pm')">Afternoon 2 PM</span>
      </div>
      <div class="submit-div" onclick="registerSeat()">Complete Registration</div>
    </div>
  </div>
</body>
</html>`;

export const DEMO_SITES: DemoSite[] = [
  {
    id: "pediatric-clinic",
    name: "Maplewood Pediatric Clinic",
    sector: "Healthcare · Local Clinic",
    url: "https://maplewood-pediatrics.example/book",
    tagline: "Same-day appointment page blocking parents using screen readers & zoom.",
    story:
      "Small clinics rarely employ accessibility engineers. This page blocks pinch-to-zoom, hides focus outlines, leaves form fields unlabeled, uses low-contrast teal text, and relies on a non-keyboard <div> button.",
    html: PEDIATRIC_CLINIC_HTML,
  },
  {
    id: "water-utility",
    name: "Riverview Water Utility",
    sector: "Civic · Municipal Portal",
    url: "https://riverview-water.example/billing",
    tagline: "City outage notice and billing table with unreadable alerts & duplicate IDs.",
    story:
      "Residents paying bills or checking water outages encounter a faint red outage banner, duplicate input IDs breaking screen-reader labels, positive tabindex chaos, auto-playing audio, and a headerless billing table.",
    html: WATER_UTILITY_HTML,
  },
  {
    id: "public-library",
    name: "Oakridge Public Library",
    sector: "Education · Senior Workshop",
    url: "https://oakridge-library.example/seniors",
    tagline: "Irony: a senior digital workshop form that low-vision seniors can barely read.",
    story:
      "Built with warm pastel serif styles that fail contrast ratios, disables mobile pinch-zoom, skips headings, and uses clickable <span> session chips unreachable by keyboard.",
    html: LIBRARY_FORM_HTML,
  },
];

export function getDemoById(id?: string): DemoSite | undefined {
  if (!id) return undefined;
  return DEMO_SITES.find((d) => d.id === id);
}
