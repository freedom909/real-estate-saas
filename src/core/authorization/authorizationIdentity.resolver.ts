//src/core/authorization/authorizationIdentity.resolver.ts

import { GlobalRole } from "@/core/shared/domain/role";
import { AuthorizationIdentity } from "@/core/authorization/domain/authorizationIdentity";
import { AuthorizationIdentityProvider } from "@/core/authorization/application/authorizationIdentity.provider";
import { MembershipRepository } from "@/core/tenant/infrastructure/repos/membership.repo";

import { container } from "tsyringe";
import { TOKENS_TENANT } from "@/modules/tokens/tenant.tokens";

export async function resolveAuthorizationIdentity(
  source: {
    userId: string;
    globalRole: GlobalRole;
    activeTenantId?: string | null;
  }
): Promise<AuthorizationIdentity> {

  let membershipRole = null;

  if (source.activeTenantId) {

    const membershipRepository =
      container.resolve<MembershipRepository>(
        TOKENS_TENANT.repos.membershipRepo
      );

    const membership =
      await membershipRepository.findActiveByUserAndTenant(
        source.userId,
        source.activeTenantId
      );

    membershipRole = membership?.role ?? null;
  }

  const identityProvider =
    container.resolve(AuthorizationIdentityProvider);

  return identityProvider.build({
    userId: source.userId,
    globalRole: source.globalRole,
    activeTenantId: source.activeTenantId,
    membershipRole,
  });
}
