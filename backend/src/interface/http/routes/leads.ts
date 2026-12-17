import type { FastifyPluginAsync, preHandlerAsyncHookHandler } from 'fastify';
import type { CreateLead } from '../../../application/use-cases/create-lead.js';
import { createLeadDto } from '../dto/create-lead.dto.js';

export const leadRoutes = (deps: {
  createLead: CreateLead;
  perIp: { max: number; windowMs: number };
  globalLimit: preHandlerAsyncHookHandler;
}): FastifyPluginAsync => async (app) => {
  app.post('/api/leads', {
    config: { rateLimit: { max: deps.perIp.max, timeWindow: deps.perIp.windowMs } },
    preHandler: deps.globalLimit,
  }, async (req, reply) => {
    const dto = createLeadDto.parse(req.body ?? {}); // ZodError -> 400 via the central handler
    const { id } = await deps.createLead.execute({
      name: dto.name,
      phone: dto.phone,
      telegram: dto.telegram,
      preferredTime: dto.preferredTime,
      message: dto.message,
      website: dto.website,
      formToken: dto.formToken,
      captchaToken: dto.captchaToken,
      remoteIp: req.ip,
    });
    return reply.status(201).send({ id });
  });
};
