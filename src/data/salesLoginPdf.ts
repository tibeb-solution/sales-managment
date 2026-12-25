interface SalesLoginPdfDetails {
  reference: string
  username: string
  password: string
}

export async function downloadSalesLoginPdf({ reference, username, password }: SalesLoginPdfDetails) {
  const { jsPDF } = await import('jspdf')
  const document = new jsPDF({ format: 'a4', unit: 'mm' })
  const pageWidth = document.internal.pageSize.getWidth()

  document.setProperties({
    title: 'Tibeb Solutions sales login',
    subject: 'Private sales portal credentials',
    author: 'Tibeb Solutions',
  })
  document.setFillColor(248, 247, 241)
  document.rect(0, 0, pageWidth, document.internal.pageSize.getHeight(), 'F')
  document.setTextColor(48, 55, 48)
  document.setFont('helvetica', 'bold')
  document.setFontSize(21)
  document.text('Tibeb Solutions', 20, 32)

  document.setFont('helvetica', 'normal')
  document.setFontSize(11)
  document.setTextColor(112, 117, 107)
  document.text('Sales portal sign-in details', 20, 42)
  document.setDrawColor(218, 216, 205)
  document.line(20, 53, pageWidth - 20, 53)

  document.setFontSize(9)
  document.setTextColor(112, 117, 107)
  document.text('Application reference', 20, 70)
  document.setFontSize(12)
  document.setTextColor(48, 55, 48)
  document.text(reference, 20, 79)

  document.setFontSize(9)
  document.setTextColor(112, 117, 107)
  document.text('Username', 20, 103)
  document.setFillColor(255, 255, 252)
  document.setDrawColor(218, 216, 205)
  document.roundedRect(20, 110, pageWidth - 40, 23, 1, 1, 'FD')
  document.setFont('courier', 'normal')
  document.setFontSize(10)
  document.setTextColor(48, 55, 48)
  document.text(username, 25, 124)

  document.setFont('helvetica', 'normal')
  document.setFontSize(9)
  document.setTextColor(112, 117, 107)
  document.text('Password', 20, 151)
  document.setFillColor(255, 255, 252)
  document.setDrawColor(218, 216, 205)
  document.roundedRect(20, 158, pageWidth - 40, 23, 1, 1, 'FD')
  document.setFont('courier', 'bold')
  document.setFontSize(13)
  document.setTextColor(48, 75, 58)
  document.text(password, 25, 173)

  document.setFont('helvetica', 'normal')
  document.setFontSize(10)
  document.setTextColor(80, 84, 76)
  document.text('Sign in at this address:', 20, 201)
  document.setTextColor(48, 75, 58)
  document.text(`${window.location.origin}/sales`, 20, 209)
  document.setTextColor(80, 84, 76)
  document.text('No email is sent or received for these credentials.', 20, 225)
  document.text('Keep this document private. Anyone with these details can access the account.', 20, 233)

  const safeReference = reference.replace(/[^a-z0-9-]/gi, '')
  document.save(`tibeb-sales-login-${safeReference || 'credentials'}.pdf`)
}
