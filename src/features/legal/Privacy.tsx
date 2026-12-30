import { Link } from 'react-router-dom'

export default function Privacy() {
  return <article className="card mx-auto max-w-3xl space-y-5 !p-8 text-sm leading-relaxed text-navy/85">
    <header className="space-y-2">
      <h1 className="text-3xl font-extrabold text-navy">Privacy &amp; Medical Notice</h1>
      <p className="text-navy/65">Last updated: 2026-12-30</p>
    </header>

    <section className="space-y-2">
      <h2 className="text-lg font-bold text-navy">Medical disclaimer</h2>
      <p>
        AYUR helps you discover nearby pharmacies and check listed medicine availability before you travel.
        AYUR does <strong>not</strong> provide medical advice, diagnosis, treatment recommendations, or online prescriptions.
        Always consult a qualified doctor or registered pharmacist before starting, changing, or stopping any medicine.
        For prescription medicines, a valid prescription must be checked in person by a registered pharmacist at pickup.
      </p>
    </section>

    <section className="space-y-2">
      <h2 className="text-lg font-bold text-navy">What information AYUR collects</h2>
      <ul className="list-disc space-y-1 pl-5">
        <li><strong>Account details:</strong> Email address and optional name when you sign up or continue with Google.</li>
        <li><strong>Reservations:</strong> Selected medicine, pack count, pharmacy, reservation status, and short-lived pickup code.</li>
        <li><strong>Location:</strong> Your browser location is used only in memory when you click “Use my location” and is not stored in your profile or shared with pharmacies. Selected area searches appear in the page URL so you can share or bookmark them.</li>
        <li><strong>Pharmacy applications:</strong> Store name, owner/pharmacist details, phone, address, drug licence numbers, optional GSTIN, store coordinates, and uploaded licence copy (stored privately for manual review only).</li>
      </ul>
    </section>

    <section className="space-y-2">
      <h2 className="text-lg font-bold text-navy">How we protect your data</h2>
      <ul className="list-disc space-y-1 pl-5">
        <li>All data is transmitted over HTTPS and protected with PostgreSQL Row-Level Security and role-based access control.</li>
        <li>Uploaded pharmacy licence documents are stored in a private bucket and accessed only via short-lived signed URLs by authorized reviewers.</li>
        <li>AYUR does not run advertising trackers or third-party analytics SDKs.</li>
        <li>Pickup codes are deleted after collection, cancellation, rejection, or expiry.</li>
      </ul>
    </section>

    <section className="space-y-2">
      <h2 className="text-lg font-bold text-navy">Your choices, retention &amp; deletion</h2>
      <p>
        You may cancel active holds at any time from <Link className="font-semibold text-teal underline" to="/reservations">My reservations</Link>.
        To request a copy of your account data or permanent account deletion under applicable data-protection laws
        (such as India’s Digital Personal Data Protection Act, 2023), contact the AYUR deployment operator responsible for this instance.
      </p>
      <p className="text-xs text-navy/65">
        Note: This page describes AYUR’s technical privacy practices. Operators deploying AYUR commercially must publish their legal entity details, Grievance Officer contact, and formal retention schedule before onboarding real patients.
      </p>
    </section>
  </article>
}
