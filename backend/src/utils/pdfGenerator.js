import fs from 'fs';
import path from 'path';
import PDFDocument from 'pdfkit';
import { env } from '../config/env.js';

function renderHeader(doc, settings, title, subtitle = '') {
  doc.rect(0, 0, doc.page.width, 102).fill('#0F294A');
  const logoPath = path.join(env.uploadsDir, 'tkcet-logo.jpg');
  const textX = fs.existsSync(logoPath) ? 120 : 45;
  if (fs.existsSync(logoPath)) {
    try {
      doc.image(logoPath, 42, 16, { width: 66, height: 66 });
    } catch {
      // ignore image decode error
    }
  }
  doc.fillColor('#FFFFFF').fontSize(17).font('Helvetica-Bold')
    .text(settings.college_name || 'TK College of Engineering and Technology', textX, 20, { align: 'left' });
  doc.fillColor('#FDE68A').fontSize(9.5).font('Helvetica-Oblique')
    .text(`"${settings.tagline || 'Innovate Today, Lead Tomorrow.'}"`, textX, 42);
  doc.fontSize(8.5).font('Helvetica').fillColor('#CBD5E1')
    .text(`${settings.address || ''} | ${settings.phone || ''} | ${settings.email || ''}`, textX, 58);
  doc.rect(textX, 76, doc.page.width - textX - 45, 2).fill('#38BDF8');

  doc.fillColor('#0F294A').fontSize(16).font('Helvetica-Bold').text(title, 45, 118, { align: 'center' });
  if (subtitle) {
    doc.fillColor('#475569').fontSize(10).font('Helvetica').text(subtitle, 45, 139, { align: 'center' });
  }
  doc.moveDown(1.5);
}

function renderFooter(doc, verificationCode = '') {
  const y = doc.page.height - 95;
  doc.strokeColor('#CBD5E1').lineWidth(1).moveTo(45, y - 10).lineTo(doc.page.width - 45, y - 10).stroke();

  doc.fillColor('#334155').fontSize(9).font('Helvetica')
    .text('Official Seal', 60, y + 25)
    .rect(50, y, 80, 40).stroke('#94A3B8');

  doc.text('Authorized Signatory', doc.page.width - 175, y + 30)
    .moveTo(doc.page.width - 190, y + 24).lineTo(doc.page.width - 50, y + 24).stroke();

  if (verificationCode) {
    doc.fillColor('#64748B').fontSize(8)
      .text(`Verification Code: ${verificationCode} | Generated via CampusConnect CCMS`, 45, doc.page.height - 32, { align: 'center' });
  }
}

export function generateCertificatePdf(res, { certificate, holder, settings }) {
  const doc = new PDFDocument({ size: 'A4', margin: 45 });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="certificate-${certificate.serial_number}.pdf"`);
  doc.pipe(res);

  renderHeader(doc, settings, certificate.certificate_type.toUpperCase(), `Serial No: ${certificate.serial_number}  |  Issue Date: ${certificate.issue_date}`);

  doc.rect(35, 160, doc.page.width - 70, 480).lineWidth(1.5).stroke('#1E3A8A');

  const yStart = 195;
  doc.fillColor('#0F172A').fontSize(12).font('Helvetica-Bold')
    .text('TO WHOMSOEVER IT MAY CONCERN', 60, yStart, { align: 'center' });

  doc.moveDown(1.5);
  const body = certificate.holder_type === 'Student'
    ? `This is to certify that ${holder.full_name} (Register No: ${holder.register_number}, Student ID: ${holder.student_id}) is a bonafide student of this institution pursuing ${holder.course_name} in the Department of ${holder.department_name}, currently in Semester ${holder.semester_number} (${holder.academic_year || '2026-2027'}).`
    : `This is to certify that ${holder.full_name} (Employee ID: ${holder.employee_id}) is employed at this institution as ${holder.designation} in the Department of ${holder.department_name || 'Administration'} since ${holder.joining_date}.`;

  doc.font('Helvetica').fontSize(12).fillColor('#1E293B')
    .text(body, 65, yStart + 45, { width: doc.page.width - 130, lineGap: 6, align: 'justify' });

  if (certificate.purpose) {
    doc.moveDown(1.2);
    doc.text(`This ${certificate.certificate_type} is issued upon request for the purpose of: ${certificate.purpose}.`, {
      width: doc.page.width - 130,
      lineGap: 6,
    });
  }

  doc.moveDown(1.5);
  const rows = certificate.holder_type === 'Student'
    ? [
        ['Student Name', holder.full_name],
        ['Register Number', holder.register_number],
        ['Department', holder.department_name],
        ['Course & Semester', `${holder.course_name} - Sem ${holder.semester_number}`],
        ['Academic Status', holder.status],
      ]
    : [
        ['Employee Name', holder.full_name],
        ['Employee ID', holder.employee_id],
        ['Designation', holder.designation],
        ['Department', holder.department_name || 'General'],
        ['Joining Date', holder.joining_date],
      ];

  let ry = doc.y + 10;
  for (const [k, v] of rows) {
    doc.font('Helvetica-Bold').fontSize(10.5).fillColor('#0F294A').text(k, 75, ry, { width: 160 });
    doc.font('Helvetica').fillColor('#334155').text(`:  ${v || '-'}`, 235, ry);
    ry += 22;
  }

  renderFooter(doc, certificate.verification_code);
  doc.end();
}

export function generateReceiptPdf(res, { payment, fee, student, settings }) {
  const doc = new PDFDocument({ size: 'A4', margin: 45 });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="receipt-${payment.receipt_number}.pdf"`);
  doc.pipe(res);

  renderHeader(doc, settings, 'OFFICIAL FEE PAYMENT RECEIPT', `Receipt No: ${payment.receipt_number}  |  Date: ${payment.payment_date}`);

  let y = 175;
  const info = [
    ['Student Name', student.full_name],
    ['Register Number', student.register_number],
    ['Department / Course', `${student.department_name} - ${student.course_name}`],
    ['Fee Category', `${fee.fee_type} (${fee.title})`],
    ['Payment Method', `${payment.payment_method}${payment.transaction_ref ? ' | Ref: ' + payment.transaction_ref : ''}`],
  ];

  for (const [label, val] of info) {
    doc.font('Helvetica-Bold').fontSize(10.5).fillColor('#0F294A').text(label, 55, y, { width: 160 });
    doc.font('Helvetica').fillColor('#1E293B').text(`: ${val}`, 220, y);
    y += 22;
  }

  y += 15;
  doc.rect(55, y, doc.page.width - 110, 28).fill('#0F294A');
  doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(10)
    .text('Description', 70, y + 8)
    .text('Amount (INR)', doc.page.width - 180, y + 8, { width: 110, align: 'right' });

  y += 34;
  const lines = [
    ['Total Fee Billed', fee.total_amount],
    ['Scholarship / Discount', -fee.discount_amount],
    ['Amount Paid (This Transaction)', payment.amount],
    ['Total Paid To Date', fee.paid_amount],
    ['Remaining Balance', Math.max(0, fee.total_amount - fee.discount_amount - fee.paid_amount)],
  ];

  for (const [desc, amt] of lines) {
    doc.fillColor('#1E293B').font('Helvetica').fontSize(10)
      .text(desc, 70, y)
      .text(`Rs. ${Number(amt).toFixed(2)}`, doc.page.width - 180, y, { width: 110, align: 'right' });
    y += 22;
    doc.strokeColor('#E2E8F0').moveTo(55, y - 4).lineTo(doc.page.width - 55, y - 4).stroke();
  }

  renderFooter(doc, payment.receipt_number);
  doc.end();
}

export function generatePayslipPdf(res, { payslip, staff, settings }) {
  const doc = new PDFDocument({ size: 'A4', margin: 45 });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="payslip-${payslip.payslip_number}.pdf"`);
  doc.pipe(res);

  renderHeader(doc, settings, 'EMPLOYEE SALARY PAYSLIP', `Payslip No: ${payslip.payslip_number}  |  Pay Month: ${payslip.pay_month}`);

  let y = 175;
  const details = [
    ['Employee Name', staff.full_name],
    ['Employee ID', staff.employee_id],
    ['Designation', staff.designation],
    ['Department', staff.department_name || 'Administration'],
    ['Payment Status', `${payslip.payment_status}${payslip.paid_date ? ' (' + payslip.paid_date + ')' : ''}`],
  ];

  for (const [k, v] of details) {
    doc.font('Helvetica-Bold').fontSize(10.5).fillColor('#0F294A').text(k, 55, y);
    doc.font('Helvetica').fillColor('#1E293B').text(`: ${v}`, 210, y);
    y += 22;
  }

  y += 15;
  doc.rect(55, y, doc.page.width - 110, 26).fill('#1E3A8A');
  doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(10)
    .text('Earnings / Deductions Component', 70, y + 7)
    .text('Amount (INR)', doc.page.width - 180, y + 7, { width: 110, align: 'right' });

  y += 32;
  const rows = [
    ['Basic Salary', payslip.basic_salary],
    ['Allowances', payslip.allowances],
    ['Bonuses', payslip.bonuses],
    ['Gross Salary', payslip.gross_salary],
    ['Standard Deductions', -payslip.deductions],
    ['Tax Deducted', -payslip.tax_amount],
    ['Leave Deductions', -payslip.leave_deduction],
    ['NET PAYABLE SALARY', payslip.net_salary],
  ];

  rows.forEach(([label, val], idx) => {
    const isTotal = idx === 3 || idx === rows.length - 1;
    doc.font(isTotal ? 'Helvetica-Bold' : 'Helvetica').fontSize(10)
      .fillColor(isTotal ? '#0F294A' : '#334155')
      .text(label, 70, y)
      .text(`Rs. ${Number(val).toFixed(2)}`, doc.page.width - 180, y, { width: 110, align: 'right' });
    y += 22;
  });

  renderFooter(doc, payslip.payslip_number);
  doc.end();
}

export function generateMarksheetPdf(res, { exam, student, marks, result, settings }) {
  const doc = new PDFDocument({ size: 'A4', margin: 45 });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="marksheet-${student.register_number}-${exam.id}.pdf"`);
  doc.pipe(res);

  renderHeader(doc, settings, 'STATEMENT OF MARKS', `${exam.name} (${exam.exam_type}) - Semester ${exam.semester_number}`);

  let y = 170;
  doc.font('Helvetica-Bold').fontSize(10.5).fillColor('#0F294A')
    .text(`Name: ${student.full_name}`, 50, y)
    .text(`Register No: ${student.register_number}`, 340, y);
  y += 18;
  doc.font('Helvetica').fillColor('#334155')
    .text(`Department: ${student.department_name}`, 50, y)
    .text(`Course: ${student.course_name}`, 340, y);

  y += 28;
  doc.rect(45, y, doc.page.width - 90, 26).fill('#0F294A');
  doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(9)
    .text('Code', 52, y + 8)
    .text('Subject', 110, y + 8)
    .text('Int', 295, y + 8)
    .text('Ext', 330, y + 8)
    .text('Prac', 365, y + 8)
    .text('Total', 405, y + 8)
    .text('Grade', 450, y + 8)
    .text('Status', 495, y + 8);

  y += 32;
  for (const m of marks) {
    doc.fillColor('#1E293B').font('Helvetica').fontSize(9)
      .text(m.subject_code, 52, y)
      .text(m.subject_name, 110, y, { width: 175 })
      .text(String(m.internal_marks), 295, y)
      .text(String(m.external_marks), 330, y)
      .text(String(m.practical_marks), 365, y)
      .text(`${m.total_marks}/${m.max_marks}`, 405, y)
      .text(m.grade || '-', 455, y)
      .text(m.pass_status, 495, y);
    y += 22;
  }

  y += 15;
  if (result) {
    doc.rect(45, y, doc.page.width - 90, 36).fill('#F1F5F9');
    doc.fillColor('#0F294A').font('Helvetica-Bold').fontSize(10.5)
      .text(`Total: ${result.total_obtained} / ${result.total_max}   |   Percentage: ${result.percentage}%   |   GPA: ${result.gpa}   |   Result: ${result.result_status}`, 60, y + 11);
  }

  renderFooter(doc, `MS-${student.register_number}-E${exam.id}`);
  doc.end();
}

export function generateHallTicketPdf(res, { items, settings, filename = 'hall-ticket.pdf' }) {
  const doc = new PDFDocument({ size: 'A4', margin: 45 });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="${filename}"`);
  doc.pipe(res);

  items.forEach((item, index) => {
    if (index > 0) doc.addPage();
    const { certificate, student, exam, schedules = [] } = item;

    renderHeader(
      doc,
      settings,
      'EXAMINATION HALL TICKET',
      `${exam?.name || 'End Semester Examination'} (${exam?.exam_type || 'Semester'}) | Hall Ticket No: ${certificate.serial_number}`
    );

    let y = 168;
    const rows = [
      ['Student Name', student.full_name, 'Register Number', student.register_number],
      ['Department', student.department_name, 'Course', student.course_name],
      ['Semester', `Semester ${exam?.semester_number || student.semester_number}`, 'Verification Code', certificate.verification_code],
    ];
    for (const [k1, v1, k2, v2] of rows) {
      doc.font('Helvetica-Bold').fontSize(9.5).fillColor('#0F294A').text(`${k1}:`, 45, y, { width: 95 });
      doc.font('Helvetica').fillColor('#1E293B').text(String(v1 || '-'), 140, y, { width: 160 });
      doc.font('Helvetica-Bold').fillColor('#0F294A').text(`${k2}:`, 310, y, { width: 95 });
      doc.font('Helvetica').fillColor('#1E293B').text(String(v2 || '-'), 405, y, { width: 145 });
      y += 20;
    }

    y += 14;
    doc.rect(45, y, doc.page.width - 90, 24).fill('#0F294A');
    doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(8.5)
      .text('Code', 52, y + 7)
      .text('Subject Name', 112, y + 7)
      .text('Sem', 300, y + 7)
      .text('Exam Date', 338, y + 7)
      .text('Session', 415, y + 7)
      .text('Hall', 475, y + 7);

    y += 30;
    if (schedules.length === 0) {
      doc.fillColor('#64748B').font('Helvetica').fontSize(9.5)
        .text('Exam timetable schedules will appear here once finalized by COE.', 52, y);
    } else {
      for (const sc of schedules) {
        if (y > doc.page.height - 135) break;
        doc.fillColor('#1E293B').font('Helvetica').fontSize(8.8)
          .text(sc.subject_code || '-', 52, y, { width: 55 })
          .text(sc.subject_name || '-', 112, y, { width: 180 })
          .text(String(sc.semester_number || exam?.semester_number || student.semester_number), 300, y, { width: 32 })
          .text(sc.exam_date || '-', 338, y, { width: 72 })
          .text(sc.session || 'FN', 415, y, { width: 55 })
          .text(sc.hall_name || 'Main Hall', 475, y, { width: 70 });
        y += 22;
        doc.strokeColor('#E2E8F0').moveTo(45, y - 4).lineTo(doc.page.width - 45, y - 4).stroke();
      }
    }

    doc.fillColor('#475569').font('Helvetica').fontSize(8.5)
      .text('Instructions: Bring this Hall Ticket & College ID Card to every examination session.', 45, doc.page.height - 120);
    renderFooter(doc, certificate.verification_code);
  });

  doc.end();
}
