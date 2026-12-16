import { Component } from '@angular/core';
import { ApiService } from '../../core/services/api.service';

@Component({ selector: 'app-qr', template: `<h2>QR Generation</h2><input [(ngModel)]="value" placeholder="session payload"><button (click)="generate()">Generate</button><img *ngIf="img" [src]="'data:image/png;base64,'+img"/>` })
export class QrComponent {
  value=''; img='';
  constructor(private api: ApiService) {}
  generate(){ this.api.generateQr(this.value).subscribe(r=>this.img=r.imageBase64); }
}
