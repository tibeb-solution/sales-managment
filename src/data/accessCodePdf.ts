interface AccessCodePdfDetails {
  email: string
  reference: string
  accessCode: string
}

export async function downloadAccessCodePdf({ email, reference, accessCode }: AccessCodePdfDetails) {
  const { jsPDF } = await import('jspdf')
  const document = new jsPDF({ format: 'a4', unit: 'mm' })
  const pageWidth = document.internal.pageSize.getWidth()

  document.setProperties({
    title: 'Tibeb Solutions application access',
    subject: 'Applicant email and private access code',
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
  document.text('Applicant access details', 20, 42)
  document.setDrawColor(218, 216, 205)
  document.line(20, 53, pageWidth - 20, 53)

  document.setFontSize(9)
  document.setTextColor(112, 117, 107)
  document.text('APPLICATION EMAIL', 20, 71)
  document.setFontSize(12)
  document.setTextColor(48, 55, 48)
  document.text(document.splitTextToSize(email, pageWidth - 40), 20, 80)

  document.setFontSize(9)
  document.setTextColor(112, 117, 107)
  document.text('APPLICATION REFERENCE', 20, 108)
  document.setFontSize(12)
  document.setTextColor(48, 55, 48)
  document.text(reference, 20, 117)

  document.setFontSize(9)
  document.setTextColor(112, 117, 107)
  document.text('PRIVATE ACCESS CODE', 20, 147)
  document.setFillColor(255, 255, 252)
  document.setDrawColor(218, 216, 205)
  document.roundedRect(20, 155, pageWidth - 40, 25, 1, 1, 'FD')
  document.setFont('courier', 'bold')
  document.setFontSize(18)
  document.setTextColor(48, 75, 58)
  document.text(accessCode, pageWidth / 2, 171, { align: 'center' })

  document.setFont('helvetica', 'normal')
  document.setFontSize(10)
  document.setTextColor(80, 84, 76)
  document.text('Use this code with your application email to review your application.', 20, 197)
  document.text('Keep this document private. Anyone with both details can view your application.', 20, 205)
  document.text('This document does not contain a password.', 20, 213)
  document.setTextColor(48, 75, 58)
  document.text(`${window.location.origin}/applicant`, 20, 233)

  const safeReference = reference.replace(/[^a-z0-9-]/gi, '')
  document.save(`tibeb-application-access-${safeReference || 'details'}.pdf`)
}
