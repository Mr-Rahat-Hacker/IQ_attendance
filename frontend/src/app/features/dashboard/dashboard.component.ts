import { Component, OnInit, OnDestroy, AfterViewInit, ElementRef, ViewChild } from '@angular/core';
import { Router } from '@angular/router';
import { ApiService } from '../../core/services/api.service';
import { AuthService } from '../../core/services/auth.service';

@Component({
  selector: 'app-dashboard',
  template: `
    <div class="page-header">
      <div>
        <h1>{{auth.isManagerOrAdmin() ? 'Workforce Overview' : 'My Attendance Portal'}}</h1>
        <p>{{auth.isManagerOrAdmin() ? 'Daily attendance, live shift tracking, approvals, and hardware terminals' : 'Self-service punch, shift schedule, leave balance, and personal QR badge'}}</p>
      </div>
      <div class="page-actions">
        <button class="btn btn-outline btn-sm" (click)="openMyQr()">My QR Badge</button>
        <button class="btn btn-outline btn-sm" (click)="refreshAll()">Refresh</button>
        <button *ngIf="auth.isManagerOrAdmin()" class="btn btn-primary btn-sm" (click)="go('/scanner')">Open Kiosk Scanner</button>
      </div>
    </div>

    <!-- ZINGHR SELF-SERVICE PUNCH WIDGET -->
    <div class="punch-banner" *ngIf="currentUser">
      <div>
        <div style="font-size:12px;font-weight:600;color:#64748b;margin-bottom:2px">
          {{greeting}}, {{currentUser.fullName || currentUser.username}}
        </div>
        <div class="live-clock">{{liveClock}}</div>
        <div class="meta-line">
          <span>{{todayLabel}}</span>
          <span aria-hidden="true">·</span>
          <span>{{myStatus?.shift?.name || currentUser.shiftName || 'General Shift'}} ({{myStatus?.shift?.startTime || '09:00'}}–{{myStatus?.shift?.endTime || '18:00'}})</span>
          <span aria-hidden="true">·</span>
          <span class="status-text" [class]="myStatus?.isClockedIn ? 'success' : 'muted'">
            {{myStatus?.isClockedIn ? 'Clocked In' : 'Not Clocked In'}}
          </span>
        </div>
      </div>

      <div class="punch-metrics">
        <div>
          <div class="punch-metric-label">First In</div>
          <div class="punch-metric-val">{{myStatus?.firstIn ? formatTime(myStatus.firstIn) : '—'}}</div>
        </div>
        <div>
          <div class="punch-metric-label">Last Out</div>
          <div class="punch-metric-val">{{myStatus?.lastOut ? formatTime(myStatus.lastOut) : '—'}}</div>
        </div>
        <div>
          <div class="punch-metric-label">Worked Today</div>
          <div class="punch-metric-val">{{formatDuration(myStatus?.workedMinutes || 0)}}</div>
        </div>
      </div>

      <div class="punch-controls">
        <div class="btn-group">
          <select class="form-control" style="width:auto;padding:6px 10px;font-size:12.5px" [(ngModel)]="workMode">
            <option value="OFFICE">Office (Geo-Fence)</option>
            <option value="WFH">Work From Home</option>
          </select>
          <button
            class="btn"
            [class]="myStatus?.isClockedIn ? 'btn-danger' : 'btn-success'"
            [disabled]="punching"
            (click)="doWebPunch()">
            {{punching ? 'Recording...' : (myStatus?.isClockedIn ? 'Clock Out' : 'Clock In')}}
          </button>
        </div>
        <div style="font-size:11.5px;color:#64748b" *ngIf="punchMsg">{{punchMsg}}</div>
        <div style="font-size:11.5px;color:#64748b" *ngIf="!punchMsg && myStatus?.leaveBalance">
          Leave Balance: CL {{myStatus.leaveBalance.casual}} · SL {{myStatus.leaveBalance.sick}} · EL {{myStatus.leaveBalance.earned}}
        </div>
      </div>
    </div>

    <div *ngIf="punchError" class="alert alert-error">{{punchError}}</div>

    <!-- KPI STRIP -->
    <div class="stats-grid">
      <div class="stat-card clickable" (click)="go('/attendance')">
        <div class="stat-info">
          <h3>
            {{summary.presentToday || 0}}
            <span *ngIf="auth.isManagerOrAdmin()" style="font-size:14px;font-weight:500;color:#64748b">/ {{summary.totalUsers || 0}}</span>
          </h3>
          <p>{{auth.isManagerOrAdmin() ? 'Present Today' : 'Days Present Today'}}</p>
          <div class="stat-sub">{{summary.todayAttendance || 0}} punches today</div>
        </div>
        <div class="stat-icon green">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="20 6 9 17 4 12"/></svg>
        </div>
      </div>

      <div class="stat-card clickable" (click)="go('/attendance')">
        <div class="stat-info">
          <h3>{{summary.lateToday || 0}}</h3>
          <p>Late Arrivals</p>
          <div class="stat-sub">{{summary.onLeaveToday || 0}} on approved leave</div>
        </div>
        <div class="stat-icon amber">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
        </div>
      </div>

      <div class="stat-card clickable" (click)="go('/leaves')">
        <div class="stat-info">
          <h3>{{summary.pendingApprovals || 0}}</h3>
          <p>{{auth.isManagerOrAdmin() ? 'Pending Approvals' : 'My Pending Requests'}}</p>
          <div class="stat-sub">Leave &amp; regularizations</div>
        </div>
        <div class="stat-icon blue">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>
        </div>
      </div>

      <div *ngIf="auth.isAdmin()" class="stat-card clickable" (click)="go('/devices')">
        <div class="stat-info">
          <h3>{{summary.activeDevices || 0}} <span style="font-size:14px;font-weight:500;color:#64748b">/ {{summary.totalDevices || 0}}</span></h3>
          <p>Hardware Terminals</p>
          <div class="stat-sub">Biometric, RFID &amp; QR kiosks</div>
        </div>
        <div class="stat-icon">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="4" y="4" width="16" height="16" rx="2"/><rect x="9" y="9" width="6" height="6"/><line x1="9" y1="1" x2="9" y2="4"/><line x1="15" y1="1" x2="15" y2="4"/></svg>
        </div>
      </div>

      <div *ngIf="!auth.isAdmin()" class="stat-card clickable" (click)="go('/shifts')">
        <div class="stat-info">
          <h3>{{summary.weekAttendance || 0}}</h3>
          <p>This Week Punches</p>
          <div class="stat-sub">View shifts &amp; holidays</div>
        </div>
        <div class="stat-icon">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
        </div>
      </div>
    </div>

    <!-- ANALYTICS CHARTS -->
    <div class="charts-grid">
      <div class="card">
        <div class="card-header">
          <div class="card-title">Attendance Volume — Last 7 Days</div>
          <span style="font-size:12px;color:#64748b">Total records: <strong class="tabular">{{summary.totalAttendance || 0}}</strong></span>
        </div>
        <div class="chart-container"><canvas #barChart></canvas></div>
      </div>
      <div class="card">
        <div class="card-header">
          <div class="card-title">Punches by Department</div>
        </div>
        <div class="chart-container"><canvas #doughnutChart></canvas></div>
      </div>
    </div>

    <!-- RECENT LIVE PUNCHES -->
    <div class="card">
      <div class="card-header">
        <div class="card-title">{{auth.isManagerOrAdmin() ? 'Recent Punch Activity' : 'My Recent Punches'}}</div>
        <button class="btn btn-outline btn-sm" (click)="go('/attendance')">View Full Log</button>
      </div>
      <div class="table-container">
        <table>
          <thead>
            <tr>
              <th>Employee</th>
              <th>ID</th>
              <th>Punch</th>
              <th>Shift Status</th>
              <th>Source / Terminal</th>
              <th>Location</th>
              <th>Time</th>
            </tr>
          </thead>
          <tbody>
            <tr *ngFor="let r of recent">
              <td>
                <strong>{{r.student?.fullName}}</strong>
                <div style="font-size:11.5px;color:#64748b">{{r.student?.department || '—'}}</div>
              </td>
              <td><code>{{r.student?.employeeId || '—'}}</code></td>
              <td>
                <span class="status-text" [class]="r.punchType === 'OUT' ? 'info' : 'success'">
                  {{r.punchType || 'IN'}}
                </span>
              </td>
              <td>
                <span class="status-text" [class]="statusClass(r.status)">
                  {{formatStatus(r.status, r.lateMinutes)}}
                </span>
              </td>
              <td>{{r.method || 'QR Scan'}}</td>
              <td style="color:#475569">{{r.deviceName || r.location || 'Main Campus'}}</td>
              <td class="mono" style="font-size:12px">{{formatDate(r.scannedAt)}}</td>
            </tr>
            <tr *ngIf="recent.length === 0">
              <td colspan="7" style="text-align:center;color:#64748b;padding:24px">No attendance records yet</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <!-- MY QR BADGE MODAL -->
    <div class="modal-overlay" *ngIf="showMyQr" (click)="closeQrModal($event)">
      <div class="modal-box" style="max-width:400px;text-align:center">
        <div class="modal-header">
          <h3>My Digital QR Badge</h3>
          <button class="modal-close" (click)="showMyQr=false">✕</button>
        </div>
        <div class="id-card">
          <div class="id-card-header">
            <h3>ATTENDANCEIQ</h3>
            <p>{{auth.roleLabel()}} DIGITAL PASS</p>
          </div>
          <div class="id-card-body">
            <div class="id-card-name">{{currentUser?.fullName}}</div>
            <div class="id-card-role">{{currentUser?.employeeId}} · {{currentUser?.department || 'General'}}</div>
            <div class="id-card-qr" style="border-top:none;padding-top:6px">
              <div *ngIf="!myQrBase64" style="padding:20px;color:#64748b">Generating QR...</div>
              <img *ngIf="myQrBase64" [src]="'data:image/png;base64,'+myQrBase64" alt="My QR Code">
              <p>Present this code at any QR Kiosk terminal</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  `
})
export class DashboardComponent implements OnInit, OnDestroy, AfterViewInit {
  @ViewChild('barChart') barChartRef!: ElementRef;
  @ViewChild('doughnutChart') doughnutChartRef!: ElementRef;

  currentUser: any = null;
  myStatus: any = null;
  workMode = 'OFFICE';
  punching = false;
  punchMsg = '';
  punchError = '';

  showMyQr = false;
  myQrBase64 = '';

  liveClock = '';
  todayLabel = '';
  greeting = 'Welcome';
  private clockTimer: any = null;

  summary: any = {};
  recent: any[] = [];
  dailyData: any[] = [];
  deptData: any[] = [];
  private viewReady = false;

  constructor(private api: ApiService, public auth: AuthService, private router: Router) {}

  ngOnInit() {
    this.currentUser = this.auth.getUser();
    this.updateClock();
    this.clockTimer = setInterval(() => this.updateClock(), 1000);
    this.refreshAll();
  }

  ngOnDestroy() {
    if (this.clockTimer) clearInterval(this.clockTimer);
  }

  ngAfterViewInit() {
    this.viewReady = true;
    this.tryRender();
  }

  updateClock() {
    const now = new Date();
    const h = now.getHours();
    this.greeting = h < 12 ? 'Good Morning' : h < 17 ? 'Good Afternoon' : 'Good Evening';
    this.liveClock = now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    this.todayLabel = now.toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' });
  }

  refreshAll() {
    this.api.dashboardSummary().subscribe(r => this.summary = r);
    this.api.recentAttendance().subscribe(r => this.recent = r);
    this.api.dashboardDaily().subscribe(r => { this.dailyData = r; this.tryRender(); });
    this.api.dashboardByDept().subscribe(r => { this.deptData = r; this.tryRender(); });
    if (this.currentUser?.userId) {
      this.api.myAttendanceStatus().subscribe(r => this.myStatus = r);
    }
  }

  openMyQr() {
    if (!this.currentUser?.userId) return;
    this.showMyQr = true;
    this.myQrBase64 = '';
    this.api.getUserQr(this.currentUser.userId).subscribe(r => this.myQrBase64 = r.imageBase64);
  }

  closeQrModal(e: MouseEvent) {
    if ((e.target as Element).classList.contains('modal-overlay')) this.showMyQr = false;
  }

  doWebPunch() {
    if (!this.currentUser?.userId) return;
    this.punching = true;
    this.punchError = '';
    this.punchMsg = '';

    const submit = (lat: number | null, lng: number | null) => {
      this.api.webPunch({
        workMode: this.workMode,
        punchType: this.myStatus?.isClockedIn ? 'OUT' : 'IN',
        lat,
        lng
      }).subscribe({
        next: (res: any) => {
          this.punching = false;
          this.punchMsg = `${res.punchType} recorded at ${this.formatTime(res.scannedAt)} (${res.workMode})`;
          this.refreshAll();
        },
        error: (e: any) => {
          this.punching = false;
          this.punchError = e.error?.message || 'Unable to record punch';
        }
      });
    };

    if (this.workMode === 'OFFICE' && navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        pos => submit(pos.coords.latitude, pos.coords.longitude),
        () => submit(null, null),
        { timeout: 3000 }
      );
    } else {
      submit(null, null);
    }
  }

  go(path: string) { this.router.navigate([path]); }

  tryRender() {
    if (!this.viewReady) return;
    setTimeout(() => this.renderCharts(), 150);
  }

  renderCharts() {
    const ChartJS = (window as any).Chart;
    if (!ChartJS) return;

    if (this.barChartRef && this.dailyData.length) {
      const el = this.barChartRef.nativeElement;
      if (el._chartInst) el._chartInst.destroy();
      el._chartInst = new ChartJS(el.getContext('2d'), {
        type: 'bar',
        data: {
          labels: this.dailyData.map((d: any) => d.date),
          datasets: [{
            label: 'Punches',
            data: this.dailyData.map((d: any) => d.count),
            backgroundColor: '#2563eb',
            borderRadius: 4
          }]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: { legend: { display: false } },
          scales: { y: { beginAtZero: true, ticks: { stepSize: 1 } } }
        }
      });
    }

    if (this.doughnutChartRef && this.deptData.length) {
      const el2 = this.doughnutChartRef.nativeElement;
      if (el2._chartInst) el2._chartInst.destroy();
      el2._chartInst = new ChartJS(el2.getContext('2d'), {
        type: 'doughnut',
        data: {
          labels: this.deptData.map((d: any) => d.department),
          datasets: [{
            data: this.deptData.map((d: any) => d.count),
            backgroundColor: ['#2563eb', '#16a34a', '#d97706', '#0f172a', '#0284c7', '#64748b']
          }]
        },
        options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'bottom' } } }
      });
    }
  }

  statusClass(status: string): string {
    if (status === 'LATE') return 'warning';
    if (status === 'HALF_DAY') return 'danger';
    return 'success';
  }

  formatStatus(status: string, lateMins: number): string {
    if (status === 'LATE') return `Late (${lateMins}m)`;
    if (status === 'HALF_DAY') return 'Half Day';
    if (status === 'COMPLETED') return 'Shift Done';
    return 'On Time';
  }

  formatTime(dt: string): string {
    if (!dt) return '—';
    return new Date(dt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  }

  formatDuration(mins: number): string {
    const h = Math.floor((mins || 0) / 60);
    const m = (mins || 0) % 60;
    return `${String(h).padStart(2, '0')}h ${String(m).padStart(2, '0')}m`;
  }

  formatDate(dt: string): string {
    if (!dt) return '—';
    const d = new Date(dt);
    return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })
      + ' ' + d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  }
}
