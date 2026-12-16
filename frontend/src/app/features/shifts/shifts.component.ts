import { Component, OnInit } from '@angular/core';
import { ApiService } from '../../core/services/api.service';
import { AuthService } from '../../core/services/auth.service';

@Component({
  selector: 'app-shifts',
  template: `
    <div class="page-header">
      <div>
        <h1>{{auth.isAdmin() ? 'Shifts, Geo-Fence & Holiday Policies' : 'Work Shifts & Holiday Calendar'}}</h1>
        <p>{{auth.isAdmin() ? 'Configure work shifts, late grace rules, GPS geo-fence perimeter, and annual holidays' : 'View company shift timings, geo-fence policy, and annual holidays'}}</p>
      </div>
      <button *ngIf="auth.isAdmin()" class="btn btn-primary btn-sm" (click)="showShiftModal=true">Add Shift</button>
    </div>

    <div class="grid-2">
      <!-- SHIFTS TABLE -->
      <div class="card">
        <div class="card-header">
          <div class="card-title">Configured Work Shifts</div>
        </div>
        <div class="table-container">
          <table>
            <thead>
              <tr>
                <th>Shift</th>
                <th>Timing</th>
                <th>Grace</th>
                <th>Full / Half</th>
                <th *ngIf="auth.isAdmin()" style="text-align:right">Action</th>
              </tr>
            </thead>
            <tbody>
              <tr *ngFor="let s of shifts">
                <td>
                  <strong>{{s.name}}</strong>
                  <div class="mono" style="font-size:11px;color:#64748b">{{s.code}}</div>
                </td>
                <td class="mono">{{s.startTime}} – {{s.endTime}}</td>
                <td class="mono">{{s.graceMinutes}}m</td>
                <td class="mono">{{s.fullDayHours}}h / {{s.halfDayHours}}h</td>
                <td *ngIf="auth.isAdmin()" style="text-align:right">
                  <button class="btn btn-danger btn-sm" (click)="removeShift(s.id)" [disabled]="shifts.length <= 1">Remove</button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <!-- GEO-FENCE & ATTENDANCE POLICY -->
      <div class="card" *ngIf="policy">
        <div class="card-header">
          <div class="card-title">Geo-Fence &amp; Attendance Rules</div>
          <span *ngIf="policySaved" class="status-text success">Saved</span>
        </div>

        <div class="form-group">
          <label>Organization Name</label>
          <input class="form-control" [(ngModel)]="policy.companyName" [disabled]="!auth.isAdmin()">
        </div>

        <div class="form-row">
          <div class="form-group">
            <label>Office Latitude</label>
            <input type="number" step="0.0001" class="form-control mono" [(ngModel)]="policy.officeLat" [disabled]="!auth.isAdmin()">
          </div>
          <div class="form-group">
            <label>Office Longitude</label>
            <input type="number" step="0.0001" class="form-control mono" [(ngModel)]="policy.officeLng" [disabled]="!auth.isAdmin()">
          </div>
        </div>

        <div class="form-row">
          <div class="form-group">
            <label>Geo-Fence Radius (meters)</label>
            <input type="number" class="form-control mono" [(ngModel)]="policy.geoFenceRadiusMeters" [disabled]="!auth.isAdmin()">
          </div>
          <div class="form-group">
            <label>Overtime Threshold (hours/day)</label>
            <input type="number" class="form-control mono" [(ngModel)]="policy.overtimeThresholdHours" [disabled]="!auth.isAdmin()">
          </div>
        </div>

        <div style="display:flex;gap:20px;margin:10px 0 18px;flex-wrap:wrap">
          <label style="display:flex;align-items:center;gap:8px;font-size:13px">
            <input type="checkbox" [(ngModel)]="policy.geoFenceEnabled" [disabled]="!auth.isAdmin()"> Enforce Office Geo-Fence on Web Punch
          </label>
          <label style="display:flex;align-items:center;gap:8px;font-size:13px">
            <input type="checkbox" [(ngModel)]="policy.allowWfhPunch" [disabled]="!auth.isAdmin()"> Allow Work From Home (WFH) Punch
          </label>
        </div>

        <div class="btn-group" *ngIf="auth.isAdmin()">
          <button class="btn btn-primary" (click)="savePolicy()">Save Policy</button>
          <button class="btn btn-outline" (click)="useCurrentLocation()">Use My Current GPS</button>
        </div>
      </div>
    </div>

    <!-- HOLIDAY CALENDAR -->
    <div class="card" *ngIf="policy">
      <div class="card-header">
        <div class="card-title">Company Holiday Calendar</div>
        <div class="btn-group" *ngIf="auth.isAdmin()">
          <input type="date" class="form-control" style="width:auto" [(ngModel)]="newHoliday.date">
          <input class="form-control" style="width:200px" [(ngModel)]="newHoliday.name" placeholder="Holiday name">
          <select class="form-control" style="width:auto" [(ngModel)]="newHoliday.type">
            <option value="National">National</option>
            <option value="Public">Public</option>
            <option value="Restricted">Restricted</option>
          </select>
          <button class="btn btn-primary btn-sm" (click)="addHoliday()">Add Holiday</button>
        </div>
      </div>

      <div class="table-container">
        <table>
          <thead>
            <tr>
              <th>Date</th>
              <th>Holiday Name</th>
              <th>Type</th>
              <th *ngIf="auth.isAdmin()" style="text-align:right">Action</th>
            </tr>
          </thead>
          <tbody>
            <tr *ngFor="let h of policy.holidays">
              <td class="mono">{{h.date}}</td>
              <td><strong>{{h.name}}</strong></td>
              <td>{{h.type}}</td>
              <td *ngIf="auth.isAdmin()" style="text-align:right">
                <button class="btn btn-outline btn-sm" (click)="removeHoliday(h.id)">Delete</button>
              </td>
            </tr>
            <tr *ngIf="!policy.holidays?.length">
              <td colspan="4" style="text-align:center;color:#64748b;padding:20px">No holidays configured</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <!-- ADD SHIFT MODAL -->
    <div class="modal-overlay" *ngIf="showShiftModal" (click)="closeOverlay($event)">
      <div class="modal-box" style="max-width:460px">
        <div class="modal-header">
          <h3>Create Work Shift</h3>
          <button class="modal-close" (click)="showShiftModal=false">✕</button>
        </div>
        <div class="form-row">
          <div class="form-group">
            <label>Shift Name</label>
            <input class="form-control" [(ngModel)]="newShift.name" placeholder="e.g. Evening Shift">
          </div>
          <div class="form-group">
            <label>Shift Code</label>
            <input class="form-control mono" [(ngModel)]="newShift.code" placeholder="e.g. EVE">
          </div>
        </div>
        <div class="form-row">
          <div class="form-group">
            <label>Start Time</label>
            <input type="time" class="form-control" [(ngModel)]="newShift.startTime">
          </div>
          <div class="form-group">
            <label>End Time</label>
            <input type="time" class="form-control" [(ngModel)]="newShift.endTime">
          </div>
        </div>
        <div class="form-row-3">
          <div class="form-group">
            <label>Grace (min)</label>
            <input type="number" class="form-control" [(ngModel)]="newShift.graceMinutes">
          </div>
          <div class="form-group">
            <label>Half Day (hrs)</label>
            <input type="number" class="form-control" [(ngModel)]="newShift.halfDayHours">
          </div>
          <div class="form-group">
            <label>Full Day (hrs)</label>
            <input type="number" class="form-control" [(ngModel)]="newShift.fullDayHours">
          </div>
        </div>
        <div class="btn-group">
          <button class="btn btn-primary" (click)="createShift()">Create Shift</button>
          <button class="btn btn-outline" (click)="showShiftModal=false">Cancel</button>
        </div>
      </div>
    </div>
  `
})
export class ShiftsComponent implements OnInit {
  shifts: any[] = [];
  policy: any = null;
  policySaved = false;
  showShiftModal = false;

  newShift: any = { name: '', code: '', startTime: '10:00', endTime: '19:00', graceMinutes: 15, halfDayHours: 4, fullDayHours: 8 };
  newHoliday: any = { date: '', name: '', type: 'Public' };

  constructor(private api: ApiService, public auth: AuthService) {}

  ngOnInit() {
    this.loadAll();
  }

  loadAll() {
    this.api.getShifts().subscribe(s => this.shifts = s);
    this.api.getPolicies().subscribe(p => this.policy = p);
  }

  createShift() {
    if (!this.newShift.name) return;
    this.api.createShift(this.newShift).subscribe(() => {
      this.showShiftModal = false;
      this.newShift = { name: '', code: '', startTime: '10:00', endTime: '19:00', graceMinutes: 15, halfDayHours: 4, fullDayHours: 8 };
      this.loadAll();
    });
  }

  removeShift(id: number) {
    this.api.deleteShift(id).subscribe(() => this.loadAll());
  }

  savePolicy() {
    this.api.updatePolicies(this.policy).subscribe(p => {
      this.policy = p;
      this.policySaved = true;
      setTimeout(() => this.policySaved = false, 2500);
    });
  }

  useCurrentLocation() {
    if (!navigator.geolocation || !this.policy) return;
    navigator.geolocation.getCurrentPosition(pos => {
      this.policy.officeLat = Number(pos.coords.latitude.toFixed(6));
      this.policy.officeLng = Number(pos.coords.longitude.toFixed(6));
    });
  }

  addHoliday() {
    if (!this.newHoliday.date || !this.newHoliday.name) return;
    this.api.addHoliday(this.newHoliday).subscribe(() => {
      this.newHoliday = { date: '', name: '', type: 'Public' };
      this.loadAll();
    });
  }

  removeHoliday(id: number) {
    this.api.deleteHoliday(id).subscribe(() => this.loadAll());
  }

  closeOverlay(e: MouseEvent) {
    if ((e.target as Element).classList.contains('modal-overlay')) this.showShiftModal = false;
  }
}
