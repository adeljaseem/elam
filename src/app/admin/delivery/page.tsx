import { AdminTop, needAdmin } from '@/components/admin-tools';
import { ActionForm, Submit } from '@/components/action-form';
import { eventDb } from '@/lib/supabase';
import { rupees } from '@/lib/catalog';
import { DeliveryWeightRateFields } from '@/components/delivery-weight-rate-fields';

export default async function Delivery() {
  await needAdmin();
  const db = eventDb();
  const [regionResult, pinResult, zoneResult, rateResult] = await Promise.all([
    db.from('elam_delivery_regions').select('*').eq('state_code', 'KL').single(),
    db.from('elam_kerala_pins').select('pin', { count: 'exact', head: true }),
    db.from('elam_delivery_zones').select('*').order('pin'),
    db.from('elam_delivery_weight_rates').select('max_weight_grams,postage_paise,packing_paise,reviewed_at').eq('state_code', 'KL').order('max_weight_grams'),
  ]);
  if (regionResult.error || pinResult.error || zoneResult.error || rateResult.error || !Number.isInteger(regionResult.data?.max_weight_grams))
    throw Error('Could not load delivery settings. Check the Supabase connection and apply migration 014_catalog_delivery.sql after migrations 001–013.');
  const region = regionResult.data;
  const zones = zoneResult.data || [];
  const rates = rateResult.data || [];
  return <><AdminTop title="Postal delivery" tab="delivery" />
    <section className="admin-card stack">
      <h2>Across Kerala</h2>
      <p className="help">Use one flat charge or verified weight bands for listed Kerala PINs. Checkout checks the address and the packed weight of every size in the order. The included directory has {pinResult.count || 0} codes; check current service for your actual parcel before opening delivery.</p>
      <p><strong>{region.enabled ? 'Open' : 'Paused'}</strong> · {region.rate_mode === 'weight_tiers' ? 'Weight bands for delivery and packing' : `${rupees(String(region.postage_paise / 100))} flat delivery and packing per order`} · Up to {region.max_weight_grams / 1000} kg packed weight</p>
      <ActionForm action="/api/pantry/admin/kerala-rate" className="stack">
        <h3>Flat rate</h3>
        <label className="field">Flat Kerala delivery and packing per order ₹<input name="postage" type="number" min="0" max="10000" step="0.01" required defaultValue={(region.postage_paise / 100).toFixed(2)} /></label>
        <label className="field">Maximum packed order weight (kg)<input name="max_weight_kg" type="number" min="0.001" max="10" step="0.001" required defaultValue={region.max_weight_grams / 1000} /></label>
        <p className="help">This includes the pickle, containers and packaging for the whole order. A 5 kg size needs a limit above its measured packed weight. The maximum supported limit is 10 kg, with up to 10 packs per order. Review the flat charge and any PIN-specific charges for the full weight you allow. Saving this form uses the flat rate instead of weight bands.</p>
        <label className="check-label"><input name="verified" type="checkbox" required /> I checked that India Post accepts our packed jars and this charge covers postage, applicable tax and outer packing up to the parcel limit.</label>
        <Submit>{region.rate_mode === 'weight_tiers' ? 'Use flat rate for Kerala' : region.enabled ? 'Update flat rate' : 'Open with flat rate'}</Submit>
      </ActionForm>
      {region.enabled && <ActionForm action="/api/pantry/admin/close-kerala"><Submit className="button outline">Pause Kerala delivery</Submit></ActionForm>}
    </section>
    <section className="admin-card stack">
      <h2>Delivery and packing by weight</h2>
      <p className="help">For each band, enter the verified India Post charge including applicable tax and the outer box, cushioning and handling charge. Include the primary container and seal in the product price. The optional launch SQL stages suggested rates for your review; it does not activate them.</p>
      <p className="help">Checkout adds the measured shipping allowance for every unit, then uses the smallest band that covers that total. Use a weight allowance that covers the packed parcel and any higher volumetric weight; the site does not calculate carton dimensions. The two charges are added together and shown to the customer as delivery and packing. A PIN exception replaces this entire combined charge.</p>
      {rates.some(rate => !rate.reviewed_at) && <p className="feedback">Some saved rates are awaiting review. Check every band and verify the form before using them for new orders.</p>}
      <ActionForm action="/api/pantry/admin/weight-rates" className="stack">
        <label className="field">Maximum packed order weight (kg)<input name="max_weight_kg" type="number" min="0.001" max="10" step="0.001" required defaultValue={region.max_weight_grams / 1000} /></label>
        <DeliveryWeightRateFields key={JSON.stringify(rates)} rates={rates} />
        <p className="help">Add up to 20 bands. The largest band must cover the maximum packed order weight. Enter 0 for a charge already included elsewhere; do not count the same packing cost twice.</p>
        <label className="check-label"><input name="verified" type="checkbox" required /> I verified the postal service, current charges including tax, and packing costs for every band, and want to open Kerala delivery with these rates.</label>
        <Submit>Save and use weight bands</Submit>
      </ActionForm>
    </section>
    <section className="admin-card stack">
      <h2>PIN exceptions</h2>
      <p className="help">Use these if a listed PIN cannot receive your parcel, needs a different combined delivery and packing charge, or a new Kerala PIN is missing. An open PIN exception replaces the flat rate or weight band for the full allowed parcel weight. Postal routes and rates can change; this list is a snapshot, not live India Post serviceability.</p>
      <details className="edit-fold"><summary>Close one PIN</summary>
        <ActionForm action="/api/pantry/admin/block-kerala-pin" className="stack"><label className="field">Kerala PIN<input name="pin" inputMode="numeric" pattern="[1-9][0-9]{5}" maxLength={6} required /></label><Submit>Close this PIN</Submit></ActionForm>
      </details>
      <details className="edit-fold"><summary>Set a different charge or reopen a PIN</summary>
        <ActionForm action="/api/pantry/admin/delivery" className="stack"><label className="field">Kerala PIN<input name="pin" inputMode="numeric" pattern="[1-9][0-9]{5}" maxLength={6} required /></label><label className="field">Total delivery and packing for this PIN ₹<input name="postage" type="number" min="0" max="10000" step="0.01" required /></label><label className="check-label"><input name="verified" type="checkbox" required /> I verified this Kerala PIN, service and total charge for the full parcel limit.</label><Submit>Save PIN charge</Submit></ActionForm>
      </details>
      <details className="edit-fold"><summary>Add a missing Kerala PIN to the directory</summary>
        <ActionForm action="/api/pantry/admin/add-kerala-pin" className="stack"><label className="field">Kerala PIN<input name="pin" inputMode="numeric" pattern="[1-9][0-9]{5}" maxLength={6} required /></label><label className="check-label"><input name="verified" type="checkbox" required /> I checked that India Post lists this PIN in Kerala.</label><Submit>Add verified PIN</Submit></ActionForm>
      </details>
      <details className="edit-fold"><summary>Remove an incorrect PIN from the directory</summary>
        <ActionForm action="/api/pantry/admin/remove-kerala-pin" className="stack"><label className="field">PIN to remove<input name="pin" inputMode="numeric" pattern="[1-9][0-9]{5}" maxLength={6} required /></label><label className="check-label"><input name="confirmed" type="checkbox" required /> Remove this PIN from the directory and stop new deliveries to it.</label><Submit>Delete PIN</Submit></ActionForm>
      </details>
      {zones.length > 0 && <ul className="order-list">{zones.map(z => <li key={z.pin}><div className="stack"><span><strong>{z.pin}</strong> · {z.enabled ? rupees(String(z.postage_paise / 100)) : 'Closed'}</span>{z.enabled && <ActionForm action="/api/pantry/admin/remove-delivery"><input type="hidden" name="pin" value={z.pin} /><Submit className="text-button">Close PIN</Submit></ActionForm>}<details className="edit-fold"><summary>Delete this PIN exception</summary><ActionForm action="/api/pantry/admin/delete-delivery" className="stack"><input type="hidden" name="pin" value={z.pin} /><p className="help">This removes the special rate or closure. If the PIN is in the Kerala directory, it will use the normal Kerala rate and delivery status.</p><label className="check-label"><input name="confirmed" type="checkbox" required /> Use the normal Kerala rules for this PIN.</label><Submit className="button outline">Delete exception</Submit></ActionForm></details></div></li>)}</ul>}
    </section></>;
}
