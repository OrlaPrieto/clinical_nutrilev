import { Injectable } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { SocialAuthService, GoogleLoginProvider } from '@abacritt/angularx-social-login';
import { from, Observable, of, switchMap, take, tap, catchError, map, throwError } from 'rxjs';

@Injectable({
  providedIn: 'root'
})
export class GoogleCalendarService {
  private apiUrl = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';
  
  // localStorage keys
  private readonly TOKEN_KEY = 'google_calendar_access_token';
  private readonly EXPIRY_KEY = 'google_calendar_token_expiry';

  constructor(
    private http: HttpClient,
    private authService: SocialAuthService
  ) { }

  // Retrieve cached token or request a new one via getAccessToken
  private getAccessToken(forcePrompt: boolean = false): Observable<string> {
    const now = new Date().getTime();
    
    if (!forcePrompt) {
       const cachedToken = localStorage.getItem(this.TOKEN_KEY);
       const expiryStr = localStorage.getItem(this.EXPIRY_KEY);
       
       if (cachedToken && expiryStr) {
           const expiryTime = parseInt(expiryStr, 10);
           if (expiryTime > now) {
               return of(cachedToken);
           } else {
               // Clear if expired
               localStorage.removeItem(this.TOKEN_KEY);
               localStorage.removeItem(this.EXPIRY_KEY);
           }
       }
    }

    return from(this.authService.getAccessToken(GoogleLoginProvider.PROVIDER_ID)).pipe(
      tap(token => {
         // Cache the token for 12 hours in localStorage so it survives page reloads (F5)
         const expiryTime = new Date().getTime() + (12 * 60 * 60 * 1000);
         localStorage.setItem(this.TOKEN_KEY, token);
         localStorage.setItem(this.EXPIRY_KEY, expiryTime.toString());
      })
    );
  }

  createEvent(patientName: string, patientEmail: string, startTime: string, endTime: string, cost?: string, appointmentNumber?: string): Observable<any> {
    return this.getAccessToken(false).pipe(
      switchMap(token => this.doCreateEventCall(token, patientName, patientEmail, startTime, endTime, cost, appointmentNumber)),
      catchError(err => {
        // If the native token expired and Google returns 401, force a fresh popup
        if (err.status === 401 || err.status === 403) {
          localStorage.removeItem(this.TOKEN_KEY);
          localStorage.removeItem(this.EXPIRY_KEY);
          return this.getAccessToken(true).pipe(
            switchMap(newToken => this.doCreateEventCall(newToken, patientName, patientEmail, startTime, endTime, cost, appointmentNumber))
          );
        }
        return throwError(() => err);
      })
    );
  }

  private doCreateEventCall(token: string, patientName: string, patientEmail: string, startTime: string, endTime: string, cost?: string, appointmentNumber?: string): Observable<any> {
    const headers = new HttpHeaders({
      'Authorization': `Bearer ${token}`,
      'Content-Type': 'application/json'
    });

    let summary = patientName;
    if (cost) summary += ` (${cost})`;
    if (appointmentNumber) summary += ` ${appointmentNumber}`;

    const event = {
      'summary': summary,
      'description': `${patientEmail}`,
      'location': 'Nutrilev, Privada de, Priv. Miguel Angel Olea 1034, Cuauhtémoc, Santa Rita, 31020 Chihuahua, Chih., México',
      'colorId': '8',
      'start': {
        'dateTime': startTime,
        'timeZone': 'America/Chihuahua'
      },
      'end': {
        'dateTime': endTime,
        'timeZone': 'America/Chihuahua'
      },
      'reminders': {
        'useDefault': true
      }
    };

    return this.http.post(this.apiUrl, event, { headers });
  }
}
