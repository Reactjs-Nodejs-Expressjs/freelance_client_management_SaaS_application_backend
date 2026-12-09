/**
 * Build a QR scanner payload URL for the given payment method, email/UPI, and amount.
 */
function buildPaymentScannerUrl({ paymentType, paymentEmail, upiId, amount, currency, projectName, companyName }) {
  const numAmount = Number(amount);
  const formattedAmount = Number.isFinite(numAmount) && numAmount > 0 ? numAmount.toFixed(2) : '';
  const curr = currency || 'INR';
  const itemName = projectName || 'Project Payment';
  const cleanEmail = (paymentEmail || '').trim();
  const cleanUpi = (upiId || 'akhilthadaka1@ybl').trim();
  const payeeName = companyName || 'Strategic Brand Solutions';

  if (paymentType === 'PayPal' && cleanEmail) {
    const base = `https://www.paypal.com/cgi-bin/webscr?cmd=_xclick&business=${encodeURIComponent(cleanEmail)}`;
    const amtPart = formattedAmount ? `&amount=${encodeURIComponent(formattedAmount)}` : '';
    return `${base}${amtPart}&currency_code=${encodeURIComponent(curr)}&item_name=${encodeURIComponent(itemName)}`;
  }

  if (paymentType === 'Razorpay' && cleanEmail) {
    const amtPart = formattedAmount ? `&amount=${encodeURIComponent(formattedAmount)}` : '';
    return `razorpay://pay?email=${encodeURIComponent(cleanEmail)}${amtPart}&currency=${encodeURIComponent(curr)}&project=${encodeURIComponent(itemName)}`;
  }

  const amtParam = formattedAmount ? `&am=${encodeURIComponent(formattedAmount)}` : '';
  return `upi://pay?pa=${encodeURIComponent(cleanUpi)}&pn=${encodeURIComponent(payeeName)}&cu=${encodeURIComponent(curr)}${amtParam}`;
}

module.exports = { buildPaymentScannerUrl };
