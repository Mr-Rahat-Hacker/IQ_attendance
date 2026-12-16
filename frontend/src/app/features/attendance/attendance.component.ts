import { Component, OnInit } from '@angular/core';
import { ApiService } from '../../core/services/api.service';

@Component({
  selector: 'app-attendance',
  template: `
    <div class="page-header">
      <div>
        <h1>Muster Roll &amp; Attendance Logs</h1>
        <p>Daily IN/OUT shift summaries, raw hardware/QR punches, and payroll-ready monthly muster roll</p>
      </div>
      <div class="page-actions">
        <button class="btn btn-outline btn-sm" (click)="loadAll()">Refresh</button>
        <button class="btn btn-success btn-sm" (click)="exportExcel()">Export Excel</button>
        <button class="btn btn-outline btn-sm" (click)="exportMusterExcel()">Muster Excel</button>
        <button class="btn btn-danger btn-sm" (click)="exportPdf()">Export PDF</button>
      </div>
    </div>

    <div style="margin-bottom:18px;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px">
      <div class="segmented">
        <button [class.active]="tab==='summary'" (click)="switchTab('summary')">Daily Summary</button>
        <button [class.active]="tab==='logs'" (click)="switchTab('logs')">Raw Punch Log</button>
        <button [class.active]="tab==='muster'" (click)="switchTab('muster')">Monthly Muster Roll</button>
      </div>

      <div class="btn-group" *ngIf="tab === 'muster'">
        <label style="font-size:12.5px;font-weight:600;color:#475569">Month:</label>
        <input type="month" class="form-control" style="width:auto" [(ngModel)]="selectedMonth" (change)="loadMuster()">
      </div>

      <div class="btn-group" *ngIf="tab !== 'muster'">
        <input class="form-control" style="width:240px" [(ngModel)]="search" placeholder="Search name, ID, department..." (input)="applyFilter()">
        <input type="date" class="form-control" style="width:auto" [(ngModel)]="dateFilter" (change)="loadAll()">
        <button *ngIf="dateFilter" class="btn btn-outline btn-sm" (click)="dateFilter='';loadAll()">Clear Date</button>
      </div>
    </div>

    <!-- TAB 1: DAILY SUMMARY (FIRST IN / LAST OUT / HOURS) -->
    <div class="card" *ngIf="tab === 'summary'">
      <div class="card-header">
        <div class="card-title">Daily Shift Attendance</div>
        <span style="font-size:12px;color:#64748b">Showing {{filteredSummary.length}} daily records</span>
      </div>
      <div *ngIf="loading" style="padding:28px;text-align:center;color:#64748b">Loading summaries...</div>
      <div class="table-container" *ngIf="!loading">
        <table>
          <thead>
            <tr>
              <th>Date</th>
              <th>Employee</th>
              <th>Shift</th>
              <th>First In</th>
              <th>Last Out</th>
              <th>Work Hours</th>
              <th>Overtime</th>
              <th>Status</th>
              <th>Primary Source</th>
            </tr>
          </thead>
          <tbody>
            <tr *ngFor="let s of filteredSummary">
              <td class="mono" style="font-size:12px">{{s.date}}</td>
              <td>
                <strong>{{s.student?.fullName}}</strong>
                <div style="font-size:11.5px;color:#64748b">{{s.student?.employeeId}} · {{s.student?.department || '—'}}</div>
              </td>
              <td>{{s.shiftName}}</td>
              <td class="mono">{{s.firstIn ? formatTime(s.firstIn) : '—'}}</td>
              <td class="mono">{{s.lastOut ? formatTime(s.lastOut) : 'Open'}}</td>
              <td class="mono">{{formatDuration(s.workedMinutes)}}</td>
              <td class="mono">{{s.overtimeMinutes ? formatDuration(s.overtimeMinutes) : '—'}}</td>
              <td>
                <span class="status-text" [class]="summaryStatusClass(s.status)">
                  {{s.status === 'LATE' ? 'Late (' + s.lateMinutes + 'm)' : s.status}}
                </span>
              </td>
              <td>{{s.source}}</td>
            </tr>
            <tr *ngIf="filteredSummary.length === 0">
              <td colspan="9" style="text-align:center;color:#64748b;padding:28px">No attendance records match your filters</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <!-- TAB 2: RAW PUNCH LOG -->
    <div class="card" *ngIf="tab === 'logs'">
      <div class="card-header">
        <div class="card-title">Raw Biometric, QR &amp; Web Punches</div>
        <span style="font-size:12px;color:#64748b">Showing {{filteredLogs.length}} punches</span>
      </div>
      <div class="table-container">
        <table>
          <thead>
            <tr>
              <th>#</th>
              <th>Employee</th>
              <th>ID</th>
              <th>Punch</th>
              <th>Status</th>
              <th>Source</th>
              <th>Device / Location</th>
              <th>Geo Status</th>
              <th>Timestamp</th>
            </tr>
          </thead>
          <tbody>
            <tr *ngFor="let a of filteredLogs; let i = index">
              <td class="mono" style="color:#94a3b8;font-size:12px">{{i+1}}</td>
              <td>
                <strong>{{a.student?.fullName}}</strong>
                <div style="font-size:11.5px;color:#64748b">{{a.student?.department || '—'}}</div>
              </td>
              <td><code>{{a.student?.employeeId || '—'}}</code></td>
              <td><span class="status-text" [class]="a.punchType === 'OUT' ? 'info' : 'success'">{{a.punchType || 'IN'}}</span></td>
              <td><span class="status-text" [class]="a.status === 'LATE' ? 'warning' : 'success'">{{a.status || 'ON_TIME'}}</span></td>
              <td>{{a.method || 'QR Scan'}}</td>
              <td>{{a.deviceName || a.location || 'Main Campus'}}</td>
              <td>{{a.geoStatus || '—'}}</td>
              <td class="mono" style="font-size:12px">{{formatDate(a.scannedAt)}}</td>
            </tr>
            <tr *ngIf="filteredLogs.length === 0">
              <td colspan="9" style="text-align:center;color:#64748b;padding:28px">No raw punches found</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <!-- TAB 3: MONTHLY MUSTER ROLL -->
    <div class="card" *ngIf="tab === 'muster'">
      <div class="card-header">
        <div class="card-title">Monthly Muster Roll — {{muster?.month}}</div>
        <div style="font-size:12px;color:#64748b">
          P: Present · L: Late · HD: Half Day · LV: Leave · H: Holiday · WO: Week Off · A: Absent
        </div>
      </div>
      <div class="table-container" *ngIf="muster">
        <table class="muster-table">
          <thead>
            <tr>
              <th class="sticky-col">Employee</th>
              <th *ngFor="let d of muster.rows[0]?.days || []" class="mono">{{d.day}}</th>
              <th>P</th>
              <th>L</th>
              <th>LV</th>
              <th>A</th>
              <th>Hrs</th>
              <th>Payable</th>
            </tr>
          </thead>
          <tbody>
            <tr *ngFor="let r of muster.rows">
              <td class="sticky-col">
                <strong>{{r.user.fullName}}</strong>
                <div style="font-size:11px;color:#64748b">{{r.user.employeeId}} · {{r.user.department}}</div>
              </td>
              <td *ngFor="let d of r.days">
                <span *ngIf="d.code !== '-'" class="muster-code" [class]="'code-' + d.code">{{d.code}}</span>
                <span *ngIf="d.code === '-'" style="color:#cbd5e1">-</span>
              </td>
              <td class="mono"><strong>{{r.presentDays}}</strong></td>
              <td class="mono">{{r.lateDays}}</td>
              <td class="mono">{{r.leaveDays}}</td>
              <td class="mono">{{r.absentDays}}</td>
              <td class="mono">{{r.totalHours}}</td>
              <td class="mono"><strong>{{r.payableDays}}</strong></td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  `
})
export class AttendanceComponent implements OnInit {
  tab: 'summary' | 'logs' | 'muster' = 'summary';
  records: any[] = [];
  filteredLogs: any[] = [];
  summaries: any[] = [];
  filteredSummary: any[] = [];
  muster: any = null;

  search = '';
  dateFilter = '';
  selectedMonth = '';
  loading = false;

  constructor(private api: ApiService) {
    const now = new Date();
    this.selectedMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  }

  ngOnInit() {
    this.loadAll();
    this.loadMuster();
  }

  switchTab(t: 'summary' | 'logs' | 'muster') {
    this.tab = t;
    if (t === 'muster' && !this.muster) this.loadMuster();
  }

  loadAll() {
    this.loading = true;
    const d = this.dateFilter || undefined;
    this.api.dailySummary(d).subscribe({
      next: r => { this.summaries = r; this.applyFilter(); this.loading = false; },
      error: () => { this.loading = false; }
    });
    this.api.attendanceList(d).subscribe({
      next: r => { this.records = r; this.applyFilter(); }
    });
  }

  loadMuster() {
    this.api.monthlyMuster(this.selectedMonth).subscribe(r => this.muster = r);
  }

  applyFilter() {
    const q = this.search.toLowerCase().trim();
    const match = (s: any) =>
      !q ||
      s?.fullName?.toLowerCase().includes(q) ||
      s?.employeeId?.toLowerCase().includes(q) ||
      s?.department?.toLowerCase().includes(q);

    this.filteredSummary = this.summaries.filter(x => match(x.student));
    this.filteredLogs = this.records.filter(x => match(x.student));
  }

  summaryStatusClass(st: string): string {
    if (st === 'LATE') return 'warning';
    if (st === 'HALF_DAY') return 'danger';
    return 'success';
  }

  formatTime(dt: string): string {
    if (!dt) return '—';
    return new Date(dt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  }

  formatDuration(mins: number): string {
    if (!mins) return '—';
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return `${h}h ${String(m).padStart(2, '0')}m`;
  }

  formatDate(dt: string): string {
    if (!dt) return '—';
    const d = new Date(dt);
    return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
      + ' ' + d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  }

  exportExcel() { this.api.downloadFile('/api/attendance/export/excel', 'attendance-logs.xlsx'); }
  exportMusterExcel() { this.api.downloadFile(`/api/attendance/export/excel?type=muster&month=${this.selectedMonth}`, `muster-${this.selectedMonth}.xlsx`); }
  exportPdf() { this.api.downloadFile('/api/attendance/export/pdf', 'attendance-report.pdf'); }
}
