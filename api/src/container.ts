import { AuthService } from './services/auth-service'
import { TicketService } from './services/ticket-service'
import { AttachmentService } from './services/attachment-service'
import { userRepository } from './repositories/user-repository'
import { ticketRepository } from './repositories/ticket-repository'
import { replyRepository } from './repositories/reply-repository'
import { attachmentRepository } from './repositories/attachment-repository'

export const authService = new AuthService(userRepository)
export const ticketService = new TicketService(ticketRepository, replyRepository, userRepository)
export const attachmentService = new AttachmentService(attachmentRepository, ticketService)
