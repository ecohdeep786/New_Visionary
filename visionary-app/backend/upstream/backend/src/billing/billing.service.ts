import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, OnModuleDestroy, OnModuleInit, ServiceUnavailableException } from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { FirebaseProductService } from '../auth/firebase-product/firebase-product.service';
import { BILLING_PLANS, externalId, offer, recordInput } from './catalog';
import { BillingRepository } from './billing.repository';
import { freeBillingAccount } from './billing-account';
import { invoiceDocument, chargeDocument } from './invoice';
import { PaymentProviderError, RazorpayProvider, validSignature } from './razorpay.provider';
import { GRACE_MS, DUNNING_STATUSES, lifecycleOf, releasedCapabilities, confirmed as confirmedLifecycle } from './billing-lifecycle';

const terminal = new Set(['cancelled', 'completed', 'expired']);
const statuses = new Set(['created', 'authenticated', 'active', 'pending', 'halted', 'paused', ...terminal]);
const fingerprint = (value: string) => createHash('sha256').update(value).digest('hex');
const seconds = () => Math.floor(Date.now() / 1000);
const iso = (value: number) => value > 0 ? new Date(value * 1000).toISOString() : null;
// BILL-03 dispatch state: per-account queue documents carry the retry ladder.
// The backoff grows across attempts and is rate-aware for the merchant (the
// shortest retry stays above the interactive resync window; jitter spreads a
// recovered backlog so a restart never stamps a spike into the provider).
const RETRY_LADDER = [60_000, 120_000, 300_000, 900_000, 1_800_000];
const MAX_DISPATCH_ATTEMPTS = 5;
const QUARANTINE_BACKOFF = RETRY_LADDER[RETRY_LADDER.length - 1] * 2;
const jitter = (ms: number) => Math.round(ms * (0.9 + Math.random() * 0.2));
const backoffFor = (attempts: number) => jitter(RETRY_LADDER[Math.min(Math.max(attempts, 1), RETRY_LADDER.length) - 1]);
const DISPATCH_PAGE = 20;

@Injectable()
export class BillingService implements OnModuleInit, OnModuleDestroy {
  private timer?: NodeJS.Timeout;
  private running = false;
  private stopping = false;
  constructor(private readonly repo: BillingRepository, private readonly provider: RazorpayProvider, private readonly auth: FirebaseProductService) {}
  // The environment (test|live) is owned by the repository, which resolved it
  // from configuration and bound every record path. Reading it here — rather
  // than re-deriving it — keeps one source of truth, so what a response reports
  // is exactly the namespace the data was read from (BILL-07 / KAN-108).
  private get mode() { return this.repo.mode; }
  private get paths() { return this.repo.paths; }
  catalog() {
    this.provider.settings();
    const live = this.mode === 'live';
    return { mode: this.mode, version: this.paths.catalogVersion, currency: 'INR',
      taxNote: live
        ? 'Live prices. Tax treatment follows the approved merchant policy; this catalogue is not a tax invoice.'
        : 'Test prices only. No real money is collected. Live tax invoices are not enabled.',
      plans: BILLING_PLANS, maximumYears: 10 };
  }
  private async payer(uid: string) {
    const profile = await this.auth.me(uid);
    if (!profile.onboarding_complete || profile.age_band !== 'adult') throw new ForbiddenException('Finish adult account setup before managing payments.');
    return profile;
  }
  private async update(uid: string, change: (current: any, tx: FirebaseFirestore.Transaction) => any) {
    return this.repo.transaction(async tx => {
      const ref = this.repo.account(uid), snapshot = await tx.get(ref);
      const account = await tx.get(this.repo.db().collection('visionary_accounts').doc(uid));
      const legacy = !snapshot.exists ? await tx.get(this.repo.db().collection(this.paths.legacyAccounts).doc(uid)) : null;
      if (legacy?.exists || account.data()?.storageMigration?.status === 'copying') throw new ServiceUnavailableException('Your saved account storage upgrade must finish before payment.');
      const current: any = snapshot.data() || freeBillingAccount(uid, Date.now(), this.mode);
      if (current.uid && current.uid !== uid) throw new ServiceUnavailableException('Billing identity could not be verified.');
      const next = await change(current, tx);
      if (!next) return current;
      const saved = { ...next, uid, basePlan: 'start', schemaVersion: 1, revision: current.revision + 1, updatedAt: Date.now() };
      tx.set(ref, saved);
      // Global operational index; account data remains under the verified UID.
      // Merge keeps the dispatch ladder (attempts/quarantine) that claim and
      // failure paths write in the same transaction.
      tx.set(this.repo.queue(uid), { uid, nextSyncAt: saved.nextSyncAt || null, revision: saved.revision }, { merge: true });
      return saved;
    });
  }
  // BILL-04: the one authoritative entitlement derivation. Plan display,
  // checkout intent and paid-action admission all read this, so every
  // surface agrees by construction and across devices (revision-stamped).
  // An unknown provider state - an unfinished attempt or a subscription the
  // provider has not confirmed in this period - stays pending: neither
  // granted nor denied.
  private entitlementOf(data: any) {
    const sub = data.subscription, attempt = data.attempt;
    const confirmed = !!sub && ['active', 'authenticated'].includes(sub.status);
    const paid = confirmed && sub.paidThrough > seconds() && sub.paidFrom <= seconds();
    if (paid) return { state: 'active', plan: sub.plan, validUntil: iso(sub.paidThrough), source: 'subscription', revision: data.revision };
    // An in-flight attempt stays pending; a finished one ('succeeded',
    // 'ended', 'failed') falls through to the subscription truth.
    if (attempt && !['ended', 'failed', 'succeeded'].includes(attempt.state)) return { state: 'pending', plan: attempt.plan, reason: attempt.state, validUntil: null, source: 'subscription', revision: data.revision };
    if (sub && !terminal.has(sub.status)) return { state: 'pending', plan: sub.plan, reason: sub.status, validUntil: null, source: 'subscription', revision: data.revision };
    return { state: 'free', plan: 'start', validUntil: null, source: 'free', revision: data.revision };
  }
  private view(uid: string, data: any) {
    const sub = data.subscription;
    const entitlement = this.entitlementOf(data);
    const paid = entitlement.state === 'active';
    return {
      uid, mode: this.mode, revision: data.revision, asOf: new Date().toISOString(), lastSyncedAt: data.lastSyncedAt || null,
      // The display plan is the granted plan only; a pending entitlement
      // never advertises the plan it is still waiting on.
      plan: entitlement.state === 'active' ? entitlement.plan : 'start', entitlement,
      lifecycle: lifecycleOf(data), capabilities: releasedCapabilities(),
      subscription: sub ? { id: sub.id, plan: sub.plan, interval: sub.interval, amount: sub.amount, currency: 'INR', status: sub.status, paidThrough: iso(sub.paidThrough), periodStart: iso(sub.periodStart), periodEnd: iso(sub.periodEnd), cancelAtPeriodEnd: !!sub.cancelAtPeriodEnd, renewalAt: sub.cancelAtPeriodEnd || terminal.has(sub.status) ? null : iso(sub.chargeAt), paymentMethod: sub.paymentMethod || null } : null,
      pending: data.attempt && !['ended', 'failed'].includes(data.attempt.state) && !paid ? { id: data.attempt.id, plan: data.attempt.plan, interval: data.attempt.interval, state: data.attempt.state, subscriptionId: data.attempt.subscriptionId || null, recoverable: !!data.attempt.subscriptionId && ['created', 'authenticated'].includes(sub?.status) } : null,
      invoices: data.invoices || [], syncPending: !!data.syncLease && data.syncLease.until > Date.now(), cancellationPending: !!data.cancelRequested,
    };
  }
  async studentReplyTier(uid: string): Promise<'free' | 'paid'> {
    if (this.mode !== 'live') return 'free';
    const { entitlement, plan } = await this.account(uid);
    return entitlement.state === 'active' && (plan === 'personal' || plan === 'family') ? 'paid' : 'free';
  }
  async account(uid: string) {
    const data = await this.repo.read(uid);
    const own = this.view(uid, data);
    const membership = await this.repo.safely(async () => (await this.repo.membership(uid).get()).data());
    if (membership?.owner && membership.owner !== uid) {
      const owner = this.view(membership.owner, await this.repo.read(membership.owner));
      if (owner.plan === 'family') { own.plan = 'family'; own.entitlement = { ...owner.entitlement, source: 'family-membership' }; }
      return { ...own, family: { owner: false, member: true, active: owner.plan === 'family' } };
    }
    return { ...own, family: { owner: data.subscription?.plan === 'family', member: false, members: (data.familyMembers || []).map(row => ({ uid: row.uid, email: row.email, joinedAt: row.joinedAt })), invitations: (data.familyInvitations || []).filter(row => row.expiresAt > Date.now()).map(row => ({ id: row.id, email: row.email, expiresAt: row.expiresAt })) } };
  }
  private checkoutView(data: any) {
    const attempt = data.attempt;
    if (!attempt?.subscriptionId) throw new ConflictException('This payment is being reconciled. Refresh its status before starting another checkout.');
    return { attemptId: attempt.id, subscriptionId: attempt.subscriptionId, keyId: this.provider.settings().keyId, mode: this.mode, offer: offer(attempt.plan, attempt.interval, this.paths.catalogVersion) };
  }
  async checkout(uid: string, input: unknown) {
    const payer = await this.payer(uid); this.provider.settings();
    const body = recordInput(input, ['plan', 'interval', 'commandId', 'catalogVersion']);
    const selected = offer(body.plan, body.interval, this.paths.catalogVersion), providerPlan = this.provider.planId(selected);
    if (body.catalogVersion !== this.paths.catalogVersion) throw new ConflictException('Pricing changed. Review the latest price before continuing.');
    if (typeof body.commandId !== 'string' || !/^[a-f0-9-]{36}$/.test(body.commandId)) throw new BadRequestException('A payment command identifier is required.');
    const id = randomUUID(), now = Date.now();
    const data = await this.update(uid, async (current, tx) => {
      const commandRef = this.repo.account(uid).collection('commands').doc(body.commandId);
      const previousCommand = (await tx.get(commandRef)).data();
      const membership = await tx.get(this.repo.membership(uid));
      if (membership.exists) throw new ConflictException('Leave your billing family before purchasing another subscription.');
      if (previousCommand && (previousCommand.plan !== body.plan || previousCommand.interval !== body.interval || previousCommand.attemptId !== current.attempt?.id || ['ended', 'failed', 'succeeded'].includes(current.attempt?.state))) throw new ConflictException('This checkout request was already completed or closed. Refresh billing before choosing a new payment.');
      if (current.attempt?.commandId === body.commandId && (current.attempt.plan !== body.plan || current.attempt.interval !== body.interval)) throw new ConflictException('This checkout request was already used for another plan.');
      const sub = current.subscription;
      if (sub && (!terminal.has(sub.status) || sub.paidThrough > seconds())) {
        if (current.attempt?.subscriptionId === sub.id && ['created', 'authenticated'].includes(sub.status) && current.attempt.plan === body.plan && current.attempt.interval === body.interval) return null;
        throw new ConflictException('You already have a subscription or unfinished payment. Review it before starting another.');
      }
      if (current.attempt && ['creating', 'reconciling', 'awaiting_customer'].includes(current.attempt.state)) {
        if (current.attempt.plan !== body.plan || current.attempt.interval !== body.interval) throw new ConflictException('Resolve your unfinished checkout before choosing another plan.');
        return null;
      }
      tx.create(commandRef, { uid, attemptId: id, plan: body.plan, interval: body.interval, createdAt: now });
      return { ...current, attempt: { id, commandId: body.commandId, ...selected, providerPlan, billedTo: { name: payer.full_name, email: payer.email }, state: 'creating', createdAt: now }, nextSyncAt: now };
    });
    if (data.attempt.id !== id) {
      if (!data.attempt.subscriptionId) await this.recoverCreation(uid, data);
      return this.checkoutView(await this.repo.read(uid));
    }
    let created: any;
    // The subscription commit is the spend being admitted: the plan amount
    // times its billing cycles. With BILLING_SPEND_ADMISSION=enabled the gate
    // refuses a commit that would exceed the enforced cap with a typed 503.
    const cycles = selected.interval === 'annual' ? 10 : 120;
    try {
      created = await this.provider.request('POST', 'subscriptions', { plan_id: providerPlan, quantity: 1, total_count: cycles, customer_notify: false, notes: { visionary_attempt: id, visionary_catalog: this.paths.catalogVersion }, expire_by: seconds() + 86400 }, selected.amount * cycles);
      externalId(created.id, 'sub');
      if (created.plan_id !== providerPlan) throw new PaymentProviderError(true);
    } catch (error) {
      await this.update(uid, current => current.attempt?.id === id ? { ...current, attempt: { ...current.attempt, state: error instanceof PaymentProviderError && !error.ambiguous ? 'failed' : 'reconciling' } } : null);
      throw error;
    }
    await this.attachSubscription(uid, id, created);
    return this.checkoutView(await this.repo.read(uid));
  }
  private async attachSubscription(uid: string, attemptId: string, sub: any) {
    const merchant = fingerprint(this.provider.settings().keyId);
    await this.update(uid, (current, tx) => {
      if (current.attempt?.id !== attemptId || current.attempt.providerPlan !== sub.plan_id) throw new ConflictException('The saved payment changed. Refresh billing.');
      if (current.attempt.subscriptionId && current.attempt.subscriptionId !== sub.id) throw new ConflictException('This payment needs reconciliation.');
      tx.set(this.repo.mapping(sub.id), { uid, attemptId, merchant });
      return { ...current, attempt: { ...current.attempt, subscriptionId: sub.id, state: 'awaiting_customer' }, subscription: { id: sub.id, plan: current.attempt.plan, interval: current.attempt.interval, amount: current.attempt.amount, billedTo: current.attempt.billedTo, providerPlan: sub.plan_id, status: sub.status || 'created', paidFrom: 0, paidThrough: 0, periodStart: 0, periodEnd: 0, chargeAt: 0, cancelAtPeriodEnd: false }, nextSyncAt: Date.now() };
    });
  }
  private async recoverCreation(uid: string, data: any) {
    if (!data.attempt || data.attempt.subscriptionId) return;
    if (Date.now() - data.attempt.createdAt < 30000) throw new ConflictException('Your checkout is still being prepared. Refresh in a moment.');
    // Bound lookup to the creation window. Never repeat a non-idempotent POST.
    const result = await this.provider.request('GET', `subscriptions?from=${Math.floor(data.attempt.createdAt / 1000) - 5}&count=100`);
    const matching = result.items?.filter(item => item.notes?.visionary_attempt === data.attempt.id) || [];
    if (matching.length === 1) return this.attachSubscription(uid, data.attempt.id, matching[0]);
    throw new ConflictException('Razorpay has not resolved the earlier checkout. No second subscription was created. Contact support with the saved attempt reference.');
  }
  async verify(uid: string, input: unknown) {
    const body = recordInput(input, ['attemptId', 'razorpay_payment_id', 'razorpay_subscription_id', 'razorpay_signature']);
    const data = await this.repo.read(uid), attempt = data.attempt;
    if (!attempt?.subscriptionId || attempt.id !== body.attemptId || body.razorpay_subscription_id !== attempt.subscriptionId) throw new ConflictException('This checkout belongs to a different saved payment.');
    const paymentId = externalId(body.razorpay_payment_id, 'pay');
    if (!validSignature(`${paymentId}|${attempt.subscriptionId}`, body.razorpay_signature, this.provider.settings().secret)) throw new ForbiddenException('The payment signature could not be verified.');
    // Signature authenticates the callback, not a paid service period.
    await this.sync(uid, true);
    return this.account(uid);
  }
  async sync(uid: string, force = false) {
    let data = await this.repo.read(uid);
    if (data.attempt && !data.attempt.subscriptionId && ['creating', 'reconciling'].includes(data.attempt.state)) {
      await this.recoverCreation(uid, data); data = await this.repo.read(uid);
    }
    if (!data.subscription?.id) return this.account(uid);
    if (!force && data.lastSyncedAt && Date.now() - data.lastSyncedAt < 30000) return this.account(uid);
    const lease = randomUUID(), subId = data.subscription.id;
    const claimed = await this.update(uid, (current, tx) => {
      if (current.subscription?.id !== subId || current.syncLease?.until > Date.now() || current.commandLease?.until > Date.now()) return null;
      // The queue document moves with the claim so a concurrent dispatch pass
      // cannot re-pick this account while the lease holds.
      tx.set(this.repo.queue(uid), { uid, nextSyncAt: Date.now() + 180000 }, { merge: true });
      return { ...current, syncLease: { id: lease, until: Date.now() + 180000 }, nextSyncAt: Date.now() + 180000 };
    });
    if (claimed.syncLease?.id !== lease) return this.account(uid);
    try {
      const deadline = Date.now() + 120000;
      const withinBudget = () => { if (Date.now() > deadline) throw new ServiceUnavailableException('Payment reconciliation will continue in the next batch.'); };
      const sub = await this.provider.getSubscription(subId);
      if (sub.id !== subId || sub.plan_id !== claimed.subscription.providerPlan || !statuses.has(sub.status) || sub.quantity !== 1) throw new ServiceUnavailableException('Razorpay returned an unexpected subscription. Access has not changed.');
      const invoiceResult = await this.provider.invoices(subId);
      if (!Array.isArray(invoiceResult.items)) throw new ServiceUnavailableException('Razorpay invoice confirmation is unavailable.');
      const receipts = [], candidates = invoiceResult.items.filter(inv => inv.subscription_id === subId && inv.status === 'paid');
      // BILL-06 (KAN-107): confirmed refund adjustments are recorded on a
      // separate per-payment ledger under the immutable invoice, never on it.
      const refundAdjustments: any[] = [];
      let paidThrough = 0, paidFrom = 0;
      for (const invoice of candidates) {
        withinBudget();
        if (invoice.currency !== 'INR' || invoice.amount !== claimed.subscription.amount || invoice.amount_paid !== invoice.amount || !Number.isInteger(invoice.billing_start) || !Number.isInteger(invoice.billing_end) || invoice.billing_end <= invoice.billing_start || !/^pay_[A-Za-z0-9]+$/.test(invoice.payment_id) || !/^inv_[A-Za-z0-9]+$/.test(invoice.id)) continue;
        const retained = (claimed.invoices || []).find(row => row.id === invoice.id);
        let refund = Number(retained?.amountRefunded || 0), paymentState = retained?.status === 'processing' ? 'unconfirmed' : 'captured';
        if (invoice.billing_end > seconds()) {
          const payment = await this.provider.payment(invoice.payment_id);
          if (payment.invoice_id !== invoice.id || payment.id !== invoice.payment_id || payment.amount !== invoice.amount || payment.currency !== 'INR' || payment.status !== 'captured' || payment.captured !== true) { paymentState = 'unconfirmed'; }
          refund = Number(payment.amount_refunded || 0);
          if (!Number.isInteger(refund) || refund < 0 || refund > invoice.amount) paymentState = 'unconfirmed';
          if (paymentState === 'captured') {
            if (refund > 0) refundAdjustments.push({ paymentId: invoice.payment_id, invoiceId: invoice.id, refunded: refund, currency: invoice.currency, amount: invoice.amount });
            if (refund < invoice.amount && invoice.billing_start <= seconds() && invoice.billing_end > paidThrough) { paidFrom = invoice.billing_start; paidThrough = invoice.billing_end; }
          }
        }
        receipts.push(invoiceDocument(uid, { id: invoice.id, number: `${this.paths.invoicePrefix}-${invoice.id.slice(4)}`, mode: this.mode, plan: claimed.subscription.plan, interval: claimed.subscription.interval, amount: invoice.amount, billedTo: claimed.subscription.billedTo, currency: 'INR', issuedAt: iso(invoice.issued_at || invoice.date || invoice.paid_at), paidAt: iso(invoice.paid_at), periodStart: iso(invoice.billing_start), periodEnd: iso(invoice.billing_end), subscriptionId: subId, paymentId: invoice.payment_id, status: refund >= invoice.amount ? 'refunded' : refund > 0 ? 'partially_refunded' : paymentState === 'captured' ? 'paid' : 'processing', amountRefunded: refund }));
      }
      const adjustments = (claimed.paymentAdjustments || []).slice(0, 10);
      for (const paymentId of adjustments) {
        withinBudget();
        const mapping = await this.repo.safely(async () => (await this.repo.payment(paymentId).get()).data());
        if (!mapping || mapping.uid !== uid) continue;
        const original = await this.repo.safely(async () => (await this.repo.receipt(uid, mapping.invoiceId).get()).data());
        if (!original) continue;
        const payment = await this.provider.payment(paymentId);
        if (payment.id !== paymentId || payment.invoice_id !== original.id || payment.amount !== original.amount || payment.currency !== original.currency || !Number.isInteger(payment.amount_refunded || 0) || payment.amount_refunded < 0 || payment.amount_refunded > original.amount) throw new ServiceUnavailableException('A payment adjustment could not be confirmed.');
        const refunded = payment.amount_refunded || 0;
        refundAdjustments.push({ paymentId, invoiceId: original.id, refunded, currency: original.currency, amount: original.amount });
        receipts.push({ ...original, amountRefunded: refunded, status: refunded >= original.amount ? 'refunded' : refunded > 0 ? 'partially_refunded' : original.status });
      }
      await this.update(uid, async (current, tx) => {
        if (current.syncLease?.id !== lease || current.subscription?.id !== subId) return null;
        const history = new Map((current.invoices || []).map(row => [row.id, row]));
        const invoiceRefs = receipts.map(receipt => this.repo.receipt(uid, receipt.id));
        // Reads first, then writes (the read-before-write order a transaction requires).
        const prior = await Promise.all(invoiceRefs.map(ref => tx.get(ref)));
        for (let index = 0; index < receipts.length; index++) {
          const receipt = receipts[index];
          history.set(receipt.id, receipt);
          // The immutable invoice document holds the ORIGINAL charge only; derived
          // display state (status/amountRefunded) lives in the account list, never
          // on the document. A rewrite that changes a charge fact is refused.
          const candidate = chargeDocument(uid, receipt);
          this.repo.assertImmutableInvoice(prior[index].exists ? prior[index].data() : null, candidate);
          if (!prior[index].exists) tx.create(invoiceRefs[index], candidate);
          tx.set(this.repo.payment(receipt.paymentId), { uid, invoiceId: receipt.id, subscriptionId: receipt.subscriptionId, merchant: fingerprint(this.provider.settings().keyId) });
        }
        for (const adjustment of refundAdjustments) {
          tx.set(this.repo.adjustment(uid, adjustment.invoiceId, adjustment.paymentId), { uid, invoiceId: adjustment.invoiceId, paymentId: adjustment.paymentId, amountRefunded: adjustment.refunded, currency: adjustment.currency, amount: adjustment.amount, recordedAt: Date.now() });
        }
        current.paymentAdjustments = (current.paymentAdjustments || []).filter(id => !adjustments.includes(id));
        if (terminal.has(sub.status)) current.cancelRequested = false;
        // BILL-05: a provider charge-failure dunning status opens the grace
        // window; a confirmed paid period clears it (recovery).
        const dunning = DUNNING_STATUSES.has(sub.status);
        const recovered = confirmedLifecycle.has(sub.status) && paidThrough > seconds();
        const pastDueSince = dunning && !recovered ? (current.pastDueSince || Date.now()) : recovered ? null : current.pastDueSince || null;
        const graceUntil = dunning && !recovered ? pastDueSince + GRACE_MS : recovered ? null : current.graceUntil || null;
        const nextSyncAt = terminal.has(sub.status) && !paidThrough ? Date.now() + 86400000 : Date.now() + 60000;
        tx.set(this.repo.queue(uid), { uid, nextSyncAt, attempts: 0, quarantinedAt: null }, { merge: true });
        return { ...current, pastDueSince, graceUntil, subscription: { ...current.subscription, status: sub.status, periodStart: sub.current_start || 0, periodEnd: sub.current_end || 0, chargeAt: sub.charge_at || 0, paidFrom, paidThrough, paymentMethod: sub.payment_method || null }, attempt: current.attempt?.subscriptionId === subId ? { ...current.attempt, state: paidThrough > seconds() ? 'succeeded' : terminal.has(sub.status) ? 'ended' : 'processing' } : current.attempt, invoices: [...history.values()].sort((a: any, b: any) => String(b.paidAt).localeCompare(String(a.paidAt))).slice(0, 50), lastSyncedAt: Date.now(), syncLease: null, nextSyncAt };
      });
    } catch (error) {
      // A failed dispatch climbs the merchant-rate-aware ladder; at the
      // ceiling the account quarantines (long backoff, surfaced in the
      // backlog) instead of retry-storming the provider. Attempts live on
      // the queue document only; a fresh merchant event or an interactive
      // sync resets the ladder.
      await this.update(uid, async (current, tx) => {
        if (current.syncLease?.id !== lease) return null;
        const queueRef = this.repo.queue(uid);
        const attempts = (((await tx.get(queueRef)).data()?.attempts as number) || 0) + 1;
        const quarantined = attempts >= MAX_DISPATCH_ATTEMPTS;
        const nextSyncAt = Date.now() + (quarantined ? jitter(QUARANTINE_BACKOFF) : backoffFor(attempts));
        tx.set(queueRef, { uid, nextSyncAt, attempts, quarantinedAt: quarantined ? Date.now() : null }, { merge: true });
        return { ...current, syncLease: null, nextSyncAt };
      });
      // The dispatch layer must not ladder this failure twice.
      if (error instanceof Error) (error as any).dispatchHandled = true;
      throw error;
    }
    return this.account(uid);
  }
  async cancel(uid: string, input: unknown) {
    await this.payer(uid);
    const body = recordInput(input, ['subscriptionId', 'revision']);
    const data = await this.repo.read(uid), id = externalId(body.subscriptionId, 'sub');
    if (data.subscription?.id !== id) throw new NotFoundException('This subscription is unavailable.');
    if (data.subscription.cancelAtPeriodEnd || terminal.has(data.subscription.status)) return this.account(uid);
    if (body.revision !== data.revision) throw new ConflictException('Your billing changed on another device. Refresh before cancelling.');
    const lease = randomUUID();
    const locked = await this.update(uid, current => {
      if (current.revision !== body.revision || current.syncLease?.until > Date.now() || current.commandLease?.until > Date.now()) throw new ConflictException('Another billing change is in progress. Refresh before continuing.');
      return { ...current, commandLease: { id: lease, until: Date.now() + 30000 }, cancelRequested: true };
    });
    try {
      const pending = ['created', 'authenticated'].includes(locked.subscription.status) && !locked.subscription.paidThrough;
      const result = await this.provider.request('POST', `subscriptions/${id}/cancel`, { cancel_at_cycle_end: !pending });
      if (result.id !== id || !statuses.has(result.status)) throw new PaymentProviderError(true);
      await this.update(uid, current => current.commandLease?.id === lease ? { ...current, commandLease: null, cancelRequested: false, subscription: { ...current.subscription, cancelAtPeriodEnd: !pending, status: result.status }, attempt: pending ? { ...current.attempt, state: 'ended' } : current.attempt, nextSyncAt: Date.now() } : null);
    } catch (error) {
      // Keep the unknown command visible; reconciliation cannot assert a rollback.
      await this.update(uid, current => current.commandLease?.id === lease ? { ...current, commandLease: null, cancelRequested: true, nextSyncAt: Date.now() } : null);
      throw error;
    }
    return this.account(uid);
  }
  async invoice(uid: string, id: string) {
    externalId(id, 'inv');
    const row = await this.repo.safely(async () => (await this.repo.receipt(uid, id).get()).data());
    if (!row || row.uid !== uid) throw new NotFoundException('This invoice is unavailable for your account.');
    // BILL-06/BILL-02: the stored charge document is immutable and never holds
    // display state. Project status/refund from the account's derived ledger so
    // a receipt view can show a refund without mutating the original document.
    const account = await this.repo.read(uid);
    const display = (account?.invoices || []).find((invoice: any) => invoice.id === id);
    return { ...row, status: display?.status ?? 'paid', amountRefunded: display?.amountRefunded ?? 0 };
  }
  async inviteFamily(uid: string, input: unknown) {
    await this.payer(uid);
    const body = recordInput(input, ['email']);
    if (typeof body.email !== 'string' || body.email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email)) throw new BadRequestException('Enter the member’s account email address.');
    const email = body.email.trim().toLowerCase(), profile = await this.auth.me(uid);
    if (email === profile.email.toLowerCase()) throw new BadRequestException('Your account already occupies the owner seat.');
    const token = randomUUID(), invitation = { id: token, email, expiresAt: Date.now() + 7 * 86400000 };
    await this.update(uid, (current, tx) => {
      // Paid-action admission reads the authoritative entitlement, not the
      // display projection: a pending or unknown provider state refuses.
      const entitlement = this.entitlementOf(current);
      if (entitlement.state !== 'active' || entitlement.plan !== 'family') throw new ForbiddenException('An active Family subscription is required.');
      const pending = (current.familyInvitations || []).filter(row => row.expiresAt > Date.now());
      if (pending.some(row => row.email === email) || (current.familyMembers || []).some(row => row.email === email)) throw new ConflictException('This member already has a seat or pending invitation.');
      if ((current.familyMembers?.length || 0) + pending.length >= 5) throw new ConflictException('All six Family places are reserved, including yours. Remove a member or pending invitation first.');
      tx.create(this.repo.invitation(token), { ...invitation, owner: uid, ownerName: profile.full_name, status: 'pending' });
      return { ...current, familyInvitations: [...pending, invitation] };
    });
    return { ...invitation, path: `/dashboard/subscription?invite=${token}` };
  }
  async familyInvitation(uid: string, token: string) {
    if (!/^[a-f0-9-]{36}$/.test(token)) throw new NotFoundException('This invitation is unavailable.');
    const profile = await this.payer(uid), row = await this.repo.safely(async () => (await this.repo.invitation(token).get()).data());
    if (!row || row.status !== 'pending' || row.expiresAt <= Date.now() || row.email !== profile.email.toLowerCase()) throw new NotFoundException('This invitation is expired, unavailable, or addressed to another account.');
    return { id: token, ownerName: row.ownerName, expiresAt: row.expiresAt };
  }
  async acceptFamily(uid: string, input: unknown) {
    const body = recordInput(input, ['invitationId']);
    await this.familyInvitation(uid, body.invitationId);
    await this.repo.transaction(async tx => {
      const inviteRef = this.repo.invitation(body.invitationId), invite = (await tx.get(inviteRef)).data();
      if (invite.status !== 'pending' || invite.expiresAt <= Date.now()) throw new ConflictException('This invitation is no longer available.');
      const ownerRef = this.repo.account(invite.owner), owner: any = (await tx.get(ownerRef)).data(), own: any = (await tx.get(this.repo.account(uid))).data();
      const memberRef = this.repo.membership(uid), member = await tx.get(memberRef);
      if (invite.owner === uid || member.exists || (own?.subscription && (!terminal.has(own.subscription.status) || own.subscription.paidThrough > seconds())) || (own?.attempt && ['creating', 'reconciling'].includes(own.attempt.state))) throw new ConflictException('Resolve your existing subscription or billing family before joining.');
      if (!owner || this.view(invite.owner, owner).plan !== 'family' || (owner.familyMembers?.length || 0) >= 5 || !owner.familyInvitations?.some(row => row.id === body.invitationId)) throw new ConflictException('A Family place is no longer available.');
      tx.set(memberRef, { owner: invite.owner, joinedAt: Date.now() });
      tx.update(inviteRef, { status: 'accepted', beneficiary: uid });
      tx.update(ownerRef, { revision: owner.revision + 1, familyMembers: [...(owner.familyMembers || []), { uid, email: invite.email, joinedAt: Date.now() }], familyInvitations: owner.familyInvitations.filter(row => row.id !== body.invitationId) });
    });
    return this.account(uid);
  }
  async removeFamily(uid: string, input: unknown) {
    const body = recordInput(input, ['memberUid', 'invitationId']);
    if ((!body.memberUid && !body.invitationId) || body.memberUid && body.invitationId || body.memberUid === uid) throw new BadRequestException('Choose one member or invitation to remove.');
    await this.repo.transaction(async tx => {
      const ownerRef = this.repo.account(uid), owner: any = (await tx.get(ownerRef)).data();
      if (!owner || owner.subscription?.plan !== 'family') throw new ForbiddenException('Only the Family billing owner can manage places.');
      if (body.memberUid) {
        if (!owner.familyMembers?.some(row => row.uid === body.memberUid)) throw new NotFoundException('This member is unavailable.');
        const ref = this.repo.membership(body.memberUid), membership = await tx.get(ref);
        if (membership.data()?.owner !== uid) throw new ConflictException('This membership changed. Refresh billing.');
        tx.delete(ref); tx.update(ownerRef, { revision: owner.revision + 1, familyMembers: owner.familyMembers.filter(row => row.uid !== body.memberUid) });
      } else {
        if (!owner.familyInvitations?.some(row => row.id === body.invitationId)) throw new NotFoundException('This invitation is unavailable.');
        tx.update(this.repo.invitation(body.invitationId), { status: 'revoked' });
        tx.update(ownerRef, { revision: owner.revision + 1, familyInvitations: owner.familyInvitations.filter(row => row.id !== body.invitationId) });
      }
    });
    return this.account(uid);
  }
  async leaveFamily(uid: string) {
    await this.repo.transaction(async tx => {
      const ref = this.repo.membership(uid), member = (await tx.get(ref)).data();
      if (!member) return;
      const ownerRef = this.repo.account(member.owner), owner: any = (await tx.get(ownerRef)).data();
      tx.delete(ref);
      if (owner) tx.update(ownerRef, { revision: owner.revision + 1, familyMembers: (owner.familyMembers || []).filter(row => row.uid !== uid) });
    });
    return this.account(uid);
  }
  async webhook(raw: Buffer, signature: string, eventId: string) {
    const settings = this.provider.settings();
    if (!Buffer.isBuffer(raw) || !validSignature(raw, signature, settings.webhookSecret)) throw new ForbiddenException('Invalid payment notification signature.');
    if (typeof eventId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(eventId)) throw new BadRequestException('Missing payment event identity.');
    let payload: any;
    try { payload = JSON.parse(raw.toString('utf8')); } catch { throw new BadRequestException('Invalid payment notification.'); }
    let subscriptionId = payload.payload?.subscription?.entity?.id || payload.payload?.invoice?.entity?.subscription_id || payload.payload?.payment?.entity?.subscription_id;
    const paymentId = payload.payload?.payment?.entity?.id || payload.payload?.refund?.entity?.payment_id || payload.payload?.dispute?.entity?.payment_id;
    const digest = fingerprint(raw.toString('utf8')), key = fingerprint(`${settings.keyId}:${eventId}`);
    let mapping = subscriptionId && /^sub_[A-Za-z0-9]+$/.test(subscriptionId) ? await this.repo.safely(async () => (await this.repo.mapping(subscriptionId).get()).data()) : null;
    if (!mapping && /^pay_[A-Za-z0-9]+$/.test(paymentId || '')) {
      mapping = await this.repo.safely(async () => (await this.repo.payment(paymentId).get()).data());
      subscriptionId = mapping?.subscriptionId;
    }
    await this.repo.transaction(async tx => {
      const event = this.repo.event(key), existing = await tx.get(event);
      if (existing.exists) { if (existing.data().digest !== digest) throw new ConflictException('Payment event identity conflict.'); return; }
      const account = mapping?.merchant === fingerprint(settings.keyId) ? this.repo.account(mapping.uid) : null;
      const saved = account ? await tx.get(account) : null;
      const owner = account ? await tx.get(this.repo.db().collection('visionary_accounts').doc(mapping.uid)) : null;
      if (owner?.data()?.storageMigration?.status === 'copying') throw new ServiceUnavailableException('Account storage upgrade in progress; retry notification.');
      const pending = [...new Set([...(saved?.data()?.paymentAdjustments || []), ...(/^pay_[A-Za-z0-9]+$/.test(paymentId || '') ? [paymentId] : [])])];
      if (pending.length > 100) throw new ServiceUnavailableException('Payment adjustment processing is busy. Retry this notification.');
      tx.create(event, { digest, event: String(payload.event || '').slice(0, 100), receivedAt: Date.now(), subscriptionId: subscriptionId || null, uid: mapping?.uid || null, state: account ? 'accepted' : 'unmapped' });
      if (saved?.exists) {
        const nextSyncAt = Date.now();
        tx.update(account, { nextSyncAt, paymentAdjustments: pending });
        tx.set(this.repo.queue(mapping.uid), { uid: mapping.uid, nextSyncAt, attempts: 0, quarantinedAt: null, revision: saved.data().revision || 0 });
      }
    });
    return { received: true };
  }
  onModuleInit() {
    // Durable due times + transactional leases allow restart and multiple workers.
    // Startup never provisions anything (BILL-07 / KAN-108): there is no plan
    // creation, no charge and no provider call here. Provider plan ids come only
    // from configuration (`RAZORPAY_PLAN_*`), so a missing plan is a typed error
    // at checkout rather than an invented plan created at boot. This method only
    // starts a read-only reconciliation timer; Cloud Run uses authenticated
    // scheduled HTTP work instead of an in-process timer.
    if (process.env.K_SERVICE) return;
    this.timer = setInterval(() => { void this.reconcileDue(); }, 15000); this.timer.unref();
  }
  async scheduledReconciliation(token: unknown) {
    this.provider.authorizeReconciliation(token);
    return this.reconcileDue(true);
  }
  async reconcileDue(reportFailure = false) {
    if (this.running || this.stopping) return { skipped: true, processed: 0, failed: 0 };
    this.running = true;
    let processed = 0, failed = 0, quarantinedSkipped = 0;
    try {
      this.provider.settings();
      // Growth-appropriate dispatch: ordered, cursor-paged reads of due
      // accounts instead of an unordered whole-queue scan. Every page is a
      // bounded indexed query; the wall-clock budget bounds the pass, the
      // next pass resumes after the cursor, and each claimed account moves
      // its own queue document out of the due window inside the claim
      // transaction. Quarantined accounts are skipped, never retried here.
      const startedAt = Date.now();
      let cursor: FirebaseFirestore.QueryDocumentSnapshot | undefined;
      for (;;) {
        if (this.stopping || Date.now() - startedAt > 45000) break;
        let query: FirebaseFirestore.Query = this.repo.db().collection(this.paths.queue)
          .where('nextSyncAt', '>', 0).where('nextSyncAt', '<=', Date.now())
          .orderBy('nextSyncAt').limit(DISPATCH_PAGE);
        if (cursor) query = query.startAfter(cursor);
        const page = await this.repo.safely(() => query.get());
        if (!page.docs.length) break;
        for (const row of page.docs) {
          cursor = row;
          if (row.data()?.quarantinedAt) { quarantinedSkipped++; continue; }
          try { await this.sync(row.id); processed++; }
          catch (error) {
            failed++;
            // A pre-claim failure (storage/provider unavailable before the
            // lease) never reached the sync-owned ladder; move the queue
            // document itself so the next pass backs off instead of
            // immediately re-picking the account. Sync-handled failures
            // already climbed the ladder exactly once.
            if (!(error as any)?.dispatchHandled) {
              await this.repo.transaction(async tx => {
                const ref = this.repo.queue(row.id);
                const attempts = (((await tx.get(ref)).data()?.attempts as number) || 0) + 1;
                const quarantined = attempts >= MAX_DISPATCH_ATTEMPTS;
                tx.set(ref, { uid: row.id, attempts, nextSyncAt: Date.now() + (quarantined ? jitter(QUARANTINE_BACKOFF) : backoffFor(attempts)), quarantinedAt: quarantined ? Date.now() : null }, { merge: true });
              }).catch(() => {});
            }
          }
        }
        if (page.docs.length < DISPATCH_PAGE) break;
      }
      if (reportFailure && failed) throw new ServiceUnavailableException('Some billing work remains due. Retry reconciliation.');
      return { skipped: false, processed, failed, quarantinedSkipped };
    } catch {
      if (reportFailure) throw new ServiceUnavailableException('Billing reconciliation is temporarily unavailable. Retry this job.');
      // Missing configuration/storage does not take browser auth offline.
    }
    finally { this.running = false; }
  }

  // Backlog monitoring for the private job identity: counts only, never
  // account identifiers, bounded sampling with an explicit bound marker.
  async backlog(token: unknown) {
    this.provider.authorizeReconciliation(token);
    const now = Date.now();
    const due = await this.repo.safely(() => this.repo.db().collection(this.paths.queue).where('nextSyncAt', '>', 0).where('nextSyncAt', '<=', now).limit(101).get());
    const quarantined = await this.repo.safely(() => this.repo.db().collection(this.paths.queue).where('quarantinedAt', '>', 0).limit(101).get());
    return { dueAtLeast: due.docs.length, dueBounded: due.docs.length > 100, quarantinedAtLeast: quarantined.docs.length, quarantinedBounded: quarantined.docs.length > 100, sampledAt: now };
  }
  onModuleDestroy() { this.stopping = true; if (this.timer) clearInterval(this.timer); }
}
