import { SupabaseRepository, toCamelCaseObject } from '../../shared/integration/supabase-repository';
import type { UUID } from '../../core/types';
import { supabase } from '../../shared/integration/supabase';
import type {
  ChatChannel, IChatChannelRepository,
  ChatMessage, IChatMessageRepository,
  Announcement, IAnnouncementRepository,
  EmailLog, IEmailLogRepository,
  NotificationPreference, INotificationPreferenceRepository
} from './communication.repository';

export class SupabaseChatChannelRepository extends SupabaseRepository<ChatChannel> implements IChatChannelRepository {
  constructor() { super('flwdsk_chat_channels'); }
}

export class SupabaseChatMessageRepository extends SupabaseRepository<ChatMessage> implements IChatMessageRepository {
  constructor() { super('flwdsk_chat_messages'); }

  async findByChannel(channelId: UUID): Promise<ChatMessage[]> {
    const { data, error } = await supabase
      .from(this.tableName)
      .select()
      .eq('channel_id', channelId)
      .is('deleted_at', null)
      .order('created_at', { ascending: true });

    if (error) {
      console.warn(`Supabase findByChannel warning on ${this.tableName}:`, error.message);
      return [];
    }
    return (data ?? []).map((row) => toCamelCaseObject(row) as ChatMessage);
  }
}

export class SupabaseAnnouncementRepository extends SupabaseRepository<Announcement> implements IAnnouncementRepository {
  constructor() { super('flwdsk_announcements'); }
}

export class SupabaseEmailLogRepository extends SupabaseRepository<EmailLog> implements IEmailLogRepository {
  constructor() { super('flwdsk_email_logs'); }

  async findPending(): Promise<EmailLog[]> {
    const { data, error } = await supabase
      .from(this.tableName)
      .select()
      .eq('status', 'pending')
      .is('deleted_at', null);

    if (error) {
      console.warn(`Supabase findPending warning on ${this.tableName}:`, error.message);
      return [];
    }
    return (data ?? []).map((row) => toCamelCaseObject(row) as EmailLog);
  }
}

export class SupabaseNotificationPreferenceRepository extends SupabaseRepository<NotificationPreference> implements INotificationPreferenceRepository {
  constructor() { super('flwdsk_notification_preferences'); }

  async findByEmployee(employeeId: UUID): Promise<NotificationPreference | null> {
    const { data, error } = await supabase
      .from(this.tableName)
      .select()
      .eq('employee_id', employeeId)
      .is('deleted_at', null)
      .maybeSingle();

    if (error) {
      console.warn(`Supabase findByEmployee warning on ${this.tableName}:`, error.message);
      return null;
    }
    return data ? (toCamelCaseObject(data) as NotificationPreference) : null;
  }
}

