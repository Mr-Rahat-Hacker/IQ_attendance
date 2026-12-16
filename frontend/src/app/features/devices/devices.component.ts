import { Component, OnInit } from '@angular/core';
import { ApiService } from '../../core/services/api.service';

@Component({
  selector: 'app-devices',
  template: `
    <div class="page-header">
      <div>
        <h1>Hardware Biometric &amp; RFID Terminals</h1>
        <p>Connect physical ZKTeco/eSSL biometric machines, RFID readers, and QR kiosks via REST webhook APIs</p>
      </div>
      <button class="btn btn-primary btn-sm" (click)="showAddModal=true">Register Hardware Device</button>
    </div>

    <!-- REGISTERED DEVICES TABLE -->
    <div class="card">
      <div class="card-header">
        <div class="card-title">Connected Terminals ({{devices.length}})</div>
        <button class="btn btn-outline btn-sm" (click)="loadAll()">Refresh Status</button>
      </div>
      <div class="table-container">
        <table>
          <thead>
            <tr>
              <th>Terminal</th>
              <th>Code &amp; Type</th>
              <th>Location &amp; IP</th>
              <th>API Key</th>
              <th>Status</th>
              <th>Punches</th>
              <th style="text-align:right">Actions</th>
            </tr>
          </thead>
          <tbody>
            <tr *ngFor="let d of devices">
              <td>
                <strong>{{d.name}}</strong>
                <div style="font-size:11.5px;color:#64748b">{{d.protocol}}</div>
              </td>
              <td>
                <code>{{d.deviceCode}}</code>
                <div style="font-size:11.5px;color:#64748b">{{d.deviceType}}</div>
              </td>
              <td>
                {{d.location}}
                <div class="mono" style="font-size:11.5px;color:#64748b">{{d.ipAddress}}</div>
              </td>
              <td><code>{{d.apiKey}}</code></td>
              <td>
                <span class="status-text" [class]="d.status === 'ONLINE' ? 'success' : 'danger'">{{d.status}}</span>
                <div style="font-size:11px;color:#64748b">{{formatAgo(d.lastHeartbeat)}}</div>
              </td>
              <td class="mono">{{d.totalPunches || 0}}</td>
              <td>
                <div class="btn-group" style="justify-content:flex-end">
                  <button class="btn btn-outline btn-sm" (click)="ping(d.id)">Ping</button>
                  <button class="btn btn-danger btn-sm" (click)="remove(d.id)">Remove</button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <div class="grid-2">
      <!-- LIVE HARDWARE PUNCH SIMULATOR -->
      <div class="card">
        <div class="card-header">
          <div class="card-title">Hardware Punch Webhook Simulator</div>
          <span style="font-size:12px;color:#64748b">Hits real <code>POST /api/devices/punch</code></span>
        </div>

        <div class="form-row">
          <div class="form-group">
            <label>Source Hardware Terminal</label>
            <select class="form-control" [(ngModel)]="sim.deviceId" (change)="onDeviceChange()">
              <option *ngFor="let d of devices" [value]="d.id">{{d.name}} ({{d.deviceCode}})</option>
            </select>
          </div>
          <div class="form-group">
            <label>Punch Direction</label>
            <select class="form-control" [(ngModel)]="sim.punchType">
              <option value="AUTO">Auto (IN / OUT)</option>
              <option value="IN">IN</option>
              <option value="OUT">OUT</option>
            </select>
          </div>
        </div>

        <div class="form-row">
          <div class="form-group">
            <label>Credential Mode</label>
            <select class="form-control" [(ngModel)]="sim.credType" (change)="onUserPresetChange()">
              <option value="rfidUid">RFID Card UID</option>
              <option value="biometricId">Biometric Template ID</option>
              <option value="employeeId">Employee ID</option>
            </select>
          </div>
          <div class="form-group">
            <label>Quick Select Employee</label>
            <select class="form-control" [(ngModel)]="sim.userId" (change)="onUserPresetChange()">
              <option *ngFor="let u of users" [value]="u.id">{{u.fullName}} ({{u.rfidUid}} / {{u.biometricId}})</option>
            </select>
          </div>
        </div>

        <div class="form-row">
          <div class="form-group">
            <label>Credential Value Sent by Device</label>
            <input class="form-control mono" [(ngModel)]="sim.credValue">
          </div>
          <div class="form-group">
            <label>Body Temp (°C, optional)</label>
            <input class="form-control mono" [(ngModel)]="sim.temperature" placeholder="36.6">
          </div>
        </div>

        <button class="btn btn-primary" (click)="sendSimulatedPunch()" [disabled]="sending || !devices.length">
          {{sending ? 'Sending Webhook...' : 'Send Hardware Punch'}}
        </button>

        <div *ngIf="simResponse" style="margin-top:14px">
          <div class="alert" [class]="simError ? 'alert-error' : 'alert-success'">
            {{simError ? simResponse : 'Hardware punch accepted and logged in Attendance!'}}
          </div>
          <pre class="code-box">{{simResponseJson}}</pre>
        </div>
      </div>

      <!-- HARDWARE INTEGRATION SPEC -->
      <div class="card">
        <div class="card-header">
          <div class="card-title">Physical Device Integration Protocol</div>
        </div>
        <p style="font-size:13px;color:#475569;margin-bottom:12px">
          Point any Raspberry Pi QR scanner, ESP32 RFID reader, or ZKTeco/eSSL middleware agent to these endpoints:
        </p>

        <div style="font-size:12px;font-weight:600;color:#334155;margin-bottom:6px">1. Push Biometric / RFID / QR Punch</div>
        <pre class="code-box" style="margin-bottom:14px">{{curlExample}}</pre>

        <div style="font-size:12px;font-weight:600;color:#334155;margin-bottom:6px">2. Sync Employee Roster to Hardware Terminal</div>
        <pre class="code-box">GET {{origin}}/api/devices/sync-users
POST {{origin}}/api/devices/{{selectedDevice?.id || 1}}/heartbeat</pre>
      </div>
    </div>

    <!-- REGISTER DEVICE MODAL -->
    <div class="modal-overlay" *ngIf="showAddModal" (click)="closeOverlay($event)">
      <div class="modal-box" style="max-width:480px">
        <div class="modal-header">
          <h3>Register Hardware Terminal</h3>
          <button class="modal-close" (click)="showAddModal=false">✕</button>
        </div>
        <div class="form-group">
          <label>Terminal Name <span class="required">*</span></label>
          <input class="form-control" [(ngModel)]="newDevice.name" placeholder="e.g. Warehouse Gate eSSL X990">
        </div>
        <div class="form-row">
          <div class="form-group">
            <label>Device Type</label>
            <select class="form-control" [(ngModel)]="newDevice.deviceType">
              <option value="BIOMETRIC_FACE">Biometric Face / Finger</option>
              <option value="ZKTECO_ADMS">ZKTeco / eSSL ADMS</option>
              <option value="RFID_READER">RFID / NFC Card Reader</option>
              <option value="QR_KIOSK">QR Kiosk Tablet</option>
            </select>
          </div>
          <div class="form-group">
            <label>Device Code</label>
            <input class="form-control mono" [(ngModel)]="newDevice.deviceCode" placeholder="e.g. ZK-WH-04">
          </div>
        </div>
        <div class="form-row">
          <div class="form-group">
            <label>Location <span class="required">*</span></label>
            <input class="form-control" [(ngModel)]="newDevice.location" placeholder="e.g. Warehouse Entry">
          </div>
          <div class="form-group">
            <label>Local IP Address</label>
            <input class="form-control mono" [(ngModel)]="newDevice.ipAddress" placeholder="192.168.1.90">
          </div>
        </div>
        <div class="form-group">
          <label>Communication Protocol</label>
          <input class="form-control" [(ngModel)]="newDevice.protocol" placeholder="HTTP Push / Webhook">
        </div>
        <div class="btn-group">
          <button class="btn btn-primary" (click)="addDevice()">Generate API Key &amp; Register</button>
          <button class="btn btn-outline" (click)="showAddModal=false">Cancel</button>
        </div>
      </div>
    </div>
  `
})
export class DevicesComponent implements OnInit {
  devices: any[] = [];
  users: any[] = [];
  showAddModal = false;
  sending = false;
  simResponse: string = '';
  simResponseJson: string = '';
  simError = false;
  origin = typeof window !== 'undefined' ? window.location.origin : '';

  newDevice: any = { name: '', deviceCode: '', deviceType: 'BIOMETRIC_FACE', protocol: 'HTTP Push / Webhook', location: '', ipAddress: '192.168.1.120' };
  sim: any = { deviceId: 1, punchType: 'AUTO', credType: 'rfidUid', userId: 3, credValue: 'RFID-9003', temperature: '36.6' };

  constructor(private api: ApiService) {}

  ngOnInit() {
    this.loadAll();
    this.api.getUsers().subscribe(u => {
      this.users = u;
      if (u.length) {
        const defaultUser = u.find(x => x.username === 'student1') || u[0];
        this.sim.userId = defaultUser.id;
        this.onUserPresetChange();
      }
    });
  }

  loadAll() {
    this.api.getDevices().subscribe(d => {
      this.devices = d;
      if (d.length && !d.some(x => x.id === Number(this.sim.deviceId))) {
        this.sim.deviceId = d[0].id;
      }
    });
  }

  get selectedDevice() {
    return this.devices.find(d => d.id === Number(this.sim.deviceId)) || this.devices[0];
  }

  get curlExample(): string {
    const dev = this.selectedDevice;
    return `curl -X POST ${this.origin}/api/devices/punch \\
  -H "Content-Type: application/json" \\
  -H "x-device-key: ${dev?.apiKey || 'dev_key'}" \\
  -d '{
    "${this.sim.credType}": "${this.sim.credValue}",
    "punchType": "${this.sim.punchType}",
    "temperature": 36.6
  }'`;
  }

  onDeviceChange() {}

  onUserPresetChange() {
    const u = this.users.find(x => x.id === Number(this.sim.userId));
    if (!u) return;
    this.sim.credValue = u[this.sim.credType] || u.employeeId || u.username;
  }

  addDevice() {
    if (!this.newDevice.name || !this.newDevice.location) return;
    this.api.registerDevice(this.newDevice).subscribe(() => {
      this.showAddModal = false;
      this.newDevice = { name: '', deviceCode: '', deviceType: 'BIOMETRIC_FACE', protocol: 'HTTP Push / Webhook', location: '', ipAddress: '192.168.1.120' };
      this.loadAll();
    });
  }

  ping(id: number) {
    this.api.pingDevice(id).subscribe(() => this.loadAll());
  }

  remove(id: number) {
    this.api.deleteDevice(id).subscribe(() => this.loadAll());
  }

  sendSimulatedPunch() {
    const dev = this.selectedDevice;
    if (!dev) return;
    this.sending = true;
    this.simError = false;

    const payload: any = {
      [this.sim.credType]: this.sim.credValue,
      punchType: this.sim.punchType
    };
    if (this.sim.temperature) payload.temperature = Number(this.sim.temperature);

    this.api.simulateHardwarePunch(dev.apiKey, payload).subscribe({
      next: res => {
        this.sending = false;
        this.simResponse = 'OK';
        this.simResponseJson = JSON.stringify(res, null, 2);
        this.loadAll();
      },
      error: e => {
        this.sending = false;
        this.simError = true;
        this.simResponse = e.error?.message || 'Webhook failed';
        this.simResponseJson = JSON.stringify(e.error || { message: this.simResponse }, null, 2);
      }
    });
  }

  formatAgo(iso: string): string {
    if (!iso) return 'Never';
    const diffSec = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
    if (diffSec < 60) return `${diffSec}s ago`;
    const mins = Math.round(diffSec / 60);
    if (mins < 60) return `${mins}m ago`;
    return `${Math.round(mins / 60)}h ago`;
  }

  closeOverlay(e: MouseEvent) {
    if ((e.target as Element).classList.contains('modal-overlay')) this.showAddModal = false;
  }
}
