import { Component, OnInit } from '@angular/core';
import { ApiService } from '../../core/services/api.service';
import { AuthService } from '../../core/services/auth.service';

@Component({
  selector: 'app-leaves',
  template: `
    <div class="page-header">
      <div>
        <h1>Leaves &amp; Attendance Regularization</h1>
        <p>Leave applications, missed-punch regularizations, and manager approval workflow</p>
      </div>
      <div class="page-actions">
        <button class="btn btn-outline btn-sm" (click)="openRegModal()">Request Regularization</button>
        <button class="btn btn-primary btn-sm" (click)="openLeaveModal()">Apply for Leave</button>
      </div>
    </div>

    <!-- LEAVE BALANCE SUMMARY -->
    <div class="grid-3" style="margin-bottom:20px" *ngIf="leaveBalance">
      <div class="stat-card">
        <div class="stat-info">
          <h3>{{leaveBalance.casual}} <span style="font-size:13px;font-weight:500;color:#64748b">days</span></h3>
          <p>Casual Leave (CL)</p>
        </div>
      </div>
      <div class="stat-card">
        <div class="stat-info">
          <h3>{{leaveBalance.sick}} <span style="font-size:13px;font-weight:500;color:#64748b">days</span></h3>
          <p>Sick Leave (SL)</p>
        </div>
      </div>
      <div class="stat-card">
        <div class="stat-info">
          <h3>{{leaveBalance.earned}} <span style="font-size:13px;font-weight:500;color:#64748b">days</span></h3>
          <p>Earned Leave (EL)</p>
        </div>
      </div>
    </div>

    <div style="margin-bottom:18px;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px">
      <div class="segmented">
        <button [class.active]="tab==='leaves'" (click)="tab='leaves'">Leave Requests ({{leaves.length}})</button>
        <button [class.active]="tab==='reg'" (click)="tab='reg'">Regularizations ({{regularizations.length}})</button>
        <button *ngIf="canApprove" [class.active]="tab==='approvals'" (click)="tab='approvals'">Approvals Queue ({{pendingTotal}})</button>
      </div>
    </div>

    <!-- LEAVES TABLE -->
    <div class="card" *ngIf="tab === 'leaves'">
      <div class="card-title">Leave Applications</div>
      <div class="table-container">
        <table>
          <thead>
            <tr>
              <th>Employee</th>
              <th>Type</th>
              <th>From</th>
              <th>To</th>
              <th>Days</th>
              <th>Reason</th>
              <th>Status</th>
              <th>Reviewed By</th>
            </tr>
          </thead>
          <tbody>
            <tr *ngFor="let l of leaves">
              <td>
                <strong>{{l.user?.fullName}}</strong>
                <div style="font-size:11.5px;color:#64748b">{{l.user?.employeeId}} · {{l.user?.department}}</div>
              </td>
              <td>{{l.leaveType}}</td>
              <td class="mono">{{l.fromDate}}</td>
              <td class="mono">{{l.toDate}}</td>
              <td class="mono">{{l.days}}</td>
              <td style="max-width:240px">{{l.reason}}</td>
              <td><span class="status-text" [class]="statusClass(l.status)">{{l.status}}</span></td>
              <td style="color:#64748b">{{l.reviewedBy || '—'}}</td>
            </tr>
            <tr *ngIf="leaves.length === 0">
              <td colspan="8" style="text-align:center;color:#64748b;padding:28px">No leave applications found</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <!-- REGULARIZATIONS TABLE -->
    <div class="card" *ngIf="tab === 'reg'">
      <div class="card-title">Attendance Regularization Requests</div>
      <div class="table-container">
        <table>
          <thead>
            <tr>
              <th>Employee</th>
              <th>Date</th>
              <th>Requested In / Out</th>
              <th>Category</th>
              <th>Reason</th>
              <th>Status</th>
              <th>Reviewed By</th>
            </tr>
          </thead>
          <tbody>
            <tr *ngFor="let r of regularizations">
              <td>
                <strong>{{r.user?.fullName}}</strong>
                <div style="font-size:11.5px;color:#64748b">{{r.user?.employeeId}} · {{r.user?.department}}</div>
              </td>
              <td class="mono">{{r.date}}</td>
              <td class="mono">{{r.requestedIn}} – {{r.requestedOut}}</td>
              <td>{{formatCategory(r.category)}}</td>
              <td style="max-width:240px">{{r.reason}}</td>
              <td><span class="status-text" [class]="statusClass(r.status)">{{r.status}}</span></td>
              <td style="color:#64748b">{{r.reviewedBy || '—'}}</td>
            </tr>
            <tr *ngIf="regularizations.length === 0">
              <td colspan="7" style="text-align:center;color:#64748b;padding:28px">No regularization requests found</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <!-- APPROVALS QUEUE -->
    <div class="card" *ngIf="tab === 'approvals'">
      <div class="card-header">
        <div class="card-title">Pending Manager Approvals</div>
        <span style="font-size:12px;color:#64748b">Approving a regularization automatically records IN/OUT attendance</span>
      </div>

      <div *ngIf="!canApprove" class="alert alert-info">
        You are signed in as <strong>{{currentUser?.role}}</strong>. Sign in as HR Admin or Manager/Teacher to approve requests.
      </div>

      <div class="table-container" *ngIf="pendingLeaves.length > 0">
        <h4 style="font-size:13px;font-weight:600;margin-bottom:8px;color:#334155">Pending Leaves</h4>
        <table style="margin-bottom:20px">
          <thead>
            <tr>
              <th>Employee</th>
              <th>Leave Type</th>
              <th>Dates</th>
              <th>Reason</th>
              <th style="text-align:right">Action</th>
            </tr>
          </thead>
          <tbody>
            <tr *ngFor="let l of pendingLeaves">
              <td><strong>{{l.user?.fullName}}</strong> · {{l.user?.employeeId}}</td>
              <td>{{l.leaveType}} ({{l.days}}d)</td>
              <td class="mono">{{l.fromDate}} to {{l.toDate}}</td>
              <td>{{l.reason}}</td>
              <td>
                <div class="btn-group" style="justify-content:flex-end">
                  <button class="btn btn-success btn-sm" [disabled]="!canApprove" (click)="decideLeave(l.id, 'APPROVED')">Approve</button>
                  <button class="btn btn-danger btn-sm" [disabled]="!canApprove" (click)="decideLeave(l.id, 'REJECTED')">Reject</button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <div class="table-container" *ngIf="pendingRegs.length > 0">
        <h4 style="font-size:13px;font-weight:600;margin-bottom:8px;color:#334155">Pending Regularizations</h4>
        <table>
          <thead>
            <tr>
              <th>Employee</th>
              <th>Date &amp; Timing</th>
              <th>Category</th>
              <th>Reason</th>
              <th style="text-align:right">Action</th>
            </tr>
          </thead>
          <tbody>
            <tr *ngFor="let r of pendingRegs">
              <td><strong>{{r.user?.fullName}}</strong> · {{r.user?.employeeId}}</td>
              <td class="mono">{{r.date}} ({{r.requestedIn}}–{{r.requestedOut}})</td>
              <td>{{formatCategory(r.category)}}</td>
              <td>{{r.reason}}</td>
              <td>
                <div class="btn-group" style="justify-content:flex-end">
                  <button class="btn btn-success btn-sm" [disabled]="!canApprove" (click)="decideReg(r.id, 'APPROVED')">Approve</button>
                  <button class="btn btn-danger btn-sm" [disabled]="!canApprove" (click)="decideReg(r.id, 'REJECTED')">Reject</button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <div *ngIf="pendingTotal === 0" style="text-align:center;color:#64748b;padding:28px">
        All leave and regularization requests are up to date.
      </div>
    </div>

    <!-- APPLY LEAVE MODAL -->
    <div class="modal-overlay" *ngIf="showLeaveModal" (click)="closeModal($event, 'leave')">
      <div class="modal-box">
        <div class="modal-header">
          <h3>Apply for Leave</h3>
          <button class="modal-close" (click)="showLeaveModal=false">✕</button>
        </div>
        <div *ngIf="modalErr" class="alert alert-error">{{modalErr}}</div>
        <div class="form-group">
          <label>Leave Type</label>
          <select class="form-control" [(ngModel)]="leaveForm.leaveType">
            <option value="CASUAL">Casual Leave (CL)</option>
            <option value="SICK">Sick Leave (SL)</option>
            <option value="EARNED">Earned Leave (EL)</option>
            <option value="COMP_OFF">Comp-Off</option>
          </select>
        </div>
        <div class="form-row">
          <div class="form-group">
            <label>From Date</label>
            <input type="date" class="form-control" [(ngModel)]="leaveForm.fromDate">
          </div>
          <div class="form-group">
            <label>To Date</label>
            <input type="date" class="form-control" [(ngModel)]="leaveForm.toDate">
          </div>
        </div>
        <div class="form-group">
          <label>Reason</label>
          <textarea class="form-control" rows="3" [(ngModel)]="leaveForm.reason" placeholder="Reason for leave..."></textarea>
        </div>
        <div class="btn-group">
          <button class="btn btn-primary" (click)="submitLeave()">Submit Application</button>
          <button class="btn btn-outline" (click)="showLeaveModal=false">Cancel</button>
        </div>
      </div>
    </div>

    <!-- REGULARIZATION MODAL -->
    <div class="modal-overlay" *ngIf="showRegModal" (click)="closeModal($event, 'reg')">
      <div class="modal-box">
        <div class="modal-header">
          <h3>Request Attendance Regularization</h3>
          <button class="modal-close" (click)="showRegModal=false">✕</button>
        </div>
        <div *ngIf="modalErr" class="alert alert-error">{{modalErr}}</div>
        <div class="form-row">
          <div class="form-group">
            <label>Date</label>
            <input type="date" class="form-control" [(ngModel)]="regForm.date">
          </div>
          <div class="form-group">
            <label>Category</label>
            <select class="form-control" [(ngModel)]="regForm.category">
              <option value="MISS_PUNCH">Missed Punch</option>
              <option value="BIOMETRIC_FAIL">Biometric / RFID Read Failure</option>
              <option value="CLIENT_VISIT">On-Duty / Client Visit</option>
              <option value="WFH_CORRECTION">Work From Home Adjustment</option>
            </select>
          </div>
        </div>
        <div class="form-row">
          <div class="form-group">
            <label>Requested Check-In</label>
            <input type="time" class="form-control" [(ngModel)]="regForm.requestedIn">
          </div>
          <div class="form-group">
            <label>Requested Check-Out</label>
            <input type="time" class="form-control" [(ngModel)]="regForm.requestedOut">
          </div>
        </div>
        <div class="form-group">
          <label>Justification</label>
          <textarea class="form-control" rows="3" [(ngModel)]="regForm.reason" placeholder="Describe why regularization is needed..."></textarea>
        </div>
        <div class="btn-group">
          <button class="btn btn-primary" (click)="submitReg()">Submit Request</button>
          <button class="btn btn-outline" (click)="showRegModal=false">Cancel</button>
        </div>
      </div>
    </div>
  `
})
export class LeavesComponent implements OnInit {
  tab: 'leaves' | 'reg' | 'approvals' = 'leaves';
  currentUser: any = null;
  leaveBalance: any = null;
  leaves: any[] = [];
  regularizations: any[] = [];

  showLeaveModal = false;
  showRegModal = false;
  modalErr = '';

  leaveForm: any = { leaveType: 'CASUAL', fromDate: '', toDate: '', reason: '' };
  regForm: any = { date: '', requestedIn: '09:00', requestedOut: '18:00', category: 'MISS_PUNCH', reason: '' };

  constructor(private api: ApiService, private auth: AuthService) {}

  ngOnInit() {
    this.currentUser = this.auth.getUser();
    const today = new Date().toISOString().slice(0, 10);
    this.leaveForm.fromDate = today;
    this.leaveForm.toDate = today;
    this.regForm.date = today;
    this.loadAll();
  }

  get canApprove(): boolean {
    return this.currentUser?.role === 'ADMIN' || this.currentUser?.role === 'TEACHER';
  }

  get pendingLeaves() { return this.leaves.filter(l => l.status === 'PENDING'); }
  get pendingRegs() { return this.regularizations.filter(r => r.status === 'PENDING'); }
  get pendingTotal() { return this.pendingLeaves.length + this.pendingRegs.length; }

  loadAll() {
    this.api.getLeaves().subscribe(r => this.leaves = r);
    this.api.getRegularizations().subscribe(r => this.regularizations = r);
    if (this.currentUser?.userId) {
      this.api.myAttendanceStatus(this.currentUser.userId).subscribe(r => this.leaveBalance = r.leaveBalance);
    }
  }

  openLeaveModal() { this.modalErr = ''; this.showLeaveModal = true; }
  openRegModal() { this.modalErr = ''; this.showRegModal = true; }

  submitLeave() {
    if (!this.leaveForm.fromDate || !this.leaveForm.toDate || !this.leaveForm.reason) {
      this.modalErr = 'Please fill all required fields'; return;
    }
    this.api.applyLeave({ ...this.leaveForm, userId: this.currentUser?.userId }).subscribe({
      next: () => { this.showLeaveModal = false; this.leaveForm.reason = ''; this.loadAll(); },
      error: (e: any) => { this.modalErr = e.error?.message || 'Could not submit leave'; }
    });
  }

  submitReg() {
    if (!this.regForm.date || !this.regForm.requestedIn || !this.regForm.reason) {
      this.modalErr = 'Please fill all required fields'; return;
    }
    this.api.submitRegularization({ ...this.regForm, userId: this.currentUser?.userId }).subscribe({
      next: () => { this.showRegModal = false; this.regForm.reason = ''; this.loadAll(); },
      error: (e: any) => { this.modalErr = e.error?.message || 'Could not submit regularization'; }
    });
  }

  decideLeave(id: number, status: string) {
    this.api.updateLeaveStatus(id, status, this.currentUser?.fullName || 'HR Admin').subscribe(() => this.loadAll());
  }

  decideReg(id: number, status: string) {
    this.api.updateRegularizationStatus(id, status, this.currentUser?.fullName || 'HR Admin').subscribe(() => this.loadAll());
  }

  statusClass(st: string): string {
    if (st === 'APPROVED') return 'success';
    if (st === 'REJECTED') return 'danger';
    return 'warning';
  }

  formatCategory(c: string): string {
    const map: Record<string, string> = {
      MISS_PUNCH: 'Missed Punch',
      BIOMETRIC_FAIL: 'Biometric Failure',
      CLIENT_VISIT: 'Client Visit',
      WFH_CORRECTION: 'WFH Adjustment'
    };
    return map[c] || c;
  }

  closeModal(e: MouseEvent, type: 'leave' | 'reg') {
    if ((e.target as Element).classList.contains('modal-overlay')) {
      if (type === 'leave') this.showLeaveModal = false;
      else this.showRegModal = false;
    }
  }
}
