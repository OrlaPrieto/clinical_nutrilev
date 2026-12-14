import {
  Injectable,
  CanActivate,
  ExecutionContext,
  UnauthorizedException,
  ForbiddenException,
} from '@nestjs/common';
import { Request } from 'express';
import { AuthService } from '../../auth/auth.service';

@Injectable()
export class PatientAuthGuard implements CanActivate {
  constructor(private authService: AuthService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request>();

    // 1. Extract Token
    const authHeader = request.headers['authorization'];
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new UnauthorizedException('No authorization token provided');
    }

    const token = authHeader.split(' ')[1];

    // 2. Verify with Supabase
    const {
      data: { user },
      error,
    } = await this.authService.verifyToken(token);

    if (error || !user) {
      throw new UnauthorizedException('Invalid or expired token');
    }

    const userEmail = user.email;
    if (!userEmail) {
      throw new UnauthorizedException('Token does not contain an email');
    }

    // 3. Check Role & attach verified identity onto request
    const { role } = await this.authService.getRole(userEmail);
    (request as any).authUser = { email: userEmail, role };

    // Admins always have access
    if (role === 'admin') {
      return true;
    }

    // Patients can only access their own data
    const body = (request.body as Record<string, any>) || {};
    const query = (request.query as Record<string, any>) || {};
    const paramEmail = request.params?.email as string | undefined;
    const queryEmail = query.email as string | undefined;
    const bodyEmail = (body.email as string | undefined) || (body.patient_email as string | undefined);

    const candidateEmails = [paramEmail, queryEmail, bodyEmail].filter(Boolean) as string[];
    if (
      candidateEmails.length > 0 &&
      candidateEmails.every((e) => e.toLowerCase() === userEmail.toLowerCase())
    ) {
      return true;
    }

    // Special case for shopping-list and parsed-menu which might not have the email in the request if they only have menu_url
    // For now, we allow any authenticated user to call these endpoints (risk is low since menu_url is a long signed URL)
    if (request.path.includes('shopping-list') || request.path.includes('parsed-menu')) {
      return true;
    }

    throw new ForbiddenException(
      'Access denied: You can only access your own record',
    );
  }
}
