// backend/fix-calculate-function.js - Виправлення функції
const { Pool } = require('pg');
require('dotenv').config();

const pool = new Pool({
  user: process.env.DB_USER || 'iot_user',
  host: process.env.DB_HOST || 'localhost',
  database: process.env.DB_NAME || 'iot_devices',
  password: process.env.DB_PASSWORD || 'Tomwoker159357',
  port: process.env.DB_PORT || 5432,
});

async function fixFunction() {
  const client = await pool.connect();
  
  try {
    console.log('🔧 Fixing calculate_next_execution function...');
    
    // Видаляємо стару функцію
    await client.query('DROP FUNCTION IF EXISTS calculate_next_execution CASCADE');
    
    // Створюємо нову з правильними типами
    await client.query(`
      CREATE OR REPLACE FUNCTION calculate_next_execution(
        p_hour INTEGER,
        p_minute INTEGER,
        p_repeat_type VARCHAR,
        p_repeat_days INTEGER[],
        p_from_time TIMESTAMP WITHOUT TIME ZONE DEFAULT CURRENT_TIMESTAMP
      ) RETURNS TIMESTAMP WITHOUT TIME ZONE AS $$
      DECLARE
        v_next_time TIMESTAMP WITHOUT TIME ZONE;
        v_current_dow INTEGER;
        v_target_dow INTEGER;
        v_days_ahead INTEGER;
      BEGIN
        -- Базовий час сьогодні
        v_next_time := DATE_TRUNC('day', p_from_time)::TIMESTAMP + 
                       MAKE_INTERVAL(hours => p_hour, mins => p_minute);
        
        -- Якщо час вже минув сьогодні, беремо завтра
        IF v_next_time <= p_from_time THEN
          v_next_time := v_next_time + INTERVAL '1 day';
        END IF;
        
        -- Для once - просто повертаємо наступний час
        IF p_repeat_type = 'once' THEN
          RETURN v_next_time;
        END IF;
        
        -- Для daily - вже правильно
        IF p_repeat_type = 'daily' THEN
          RETURN v_next_time;
        END IF;
        
        -- Для weekdays (Пн-Пт)
        IF p_repeat_type = 'weekdays' THEN
          WHILE EXTRACT(DOW FROM v_next_time)::INTEGER IN (0, 6) LOOP
            v_next_time := v_next_time + INTERVAL '1 day';
          END LOOP;
          RETURN v_next_time;
        END IF;
        
        -- Для weekends (Сб-Нд)
        IF p_repeat_type = 'weekends' THEN
          WHILE EXTRACT(DOW FROM v_next_time)::INTEGER NOT IN (0, 6) LOOP
            v_next_time := v_next_time + INTERVAL '1 day';
          END LOOP;
          RETURN v_next_time;
        END IF;
        
        -- Для weekly з конкретними днями
        IF p_repeat_type = 'weekly' AND p_repeat_days IS NOT NULL THEN
          v_current_dow := EXTRACT(DOW FROM v_next_time)::INTEGER;
          
          -- Шукаємо найближчий день з repeat_days
          FOR v_target_dow IN SELECT UNNEST(p_repeat_days) ORDER BY 1 LOOP
            v_days_ahead := (v_target_dow - v_current_dow + 7) % 7;
            
            IF v_days_ahead = 0 AND v_next_time > p_from_time THEN
              RETURN v_next_time;
            ELSIF v_days_ahead > 0 THEN
              RETURN v_next_time + (v_days_ahead || ' days')::INTERVAL;
            END IF;
          END LOOP;
          
          -- Якщо не знайшли в цьому тижні, беремо перший день наступного
          v_target_dow := p_repeat_days[1];
          v_days_ahead := (v_target_dow - v_current_dow + 7) % 7;
          IF v_days_ahead = 0 THEN
            v_days_ahead := 7;
          END IF;
          RETURN v_next_time + (v_days_ahead || ' days')::INTERVAL;
        END IF;
        
        RETURN v_next_time;
      END;
      $$ LANGUAGE plpgsql;
    `);
    
    console.log('✅ Function created with correct types');
    
    // Пересотворюємо тригер
    await client.query('DROP TRIGGER IF EXISTS trigger_update_next_execution ON energy_schedules');
    
    await client.query(`
      CREATE OR REPLACE FUNCTION update_next_execution()
      RETURNS TRIGGER AS $$
      BEGIN
        IF NEW.is_enabled = true THEN
          NEW.next_execution := calculate_next_execution(
            NEW.hour,
            NEW.minute,
            NEW.repeat_type,
            NEW.repeat_days,
            COALESCE(NEW.last_executed, CURRENT_TIMESTAMP)::TIMESTAMP WITHOUT TIME ZONE
          );
        ELSE
          NEW.next_execution := NULL;
        END IF;
        
        NEW.updated_at := CURRENT_TIMESTAMP;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql;
    `);
    
    await client.query(`
      CREATE TRIGGER trigger_update_next_execution
      BEFORE INSERT OR UPDATE ON energy_schedules
      FOR EACH ROW
      EXECUTE FUNCTION update_next_execution();
    `);
    
    console.log('✅ Trigger recreated');
    
    // Тестуємо функцію
    const test = await client.query(`
      SELECT calculate_next_execution(14, 30, 'daily', NULL, CURRENT_TIMESTAMP) as next_time
    `);
    
    console.log('✅ Test successful:', test.rows[0].next_time);
    
    console.log('\n✅ Function fixed successfully!');
    
  } catch (error) {
    console.error('❌ Error:', error.message);
    console.error(error);
    process.exit(1);
  } finally {
    client.release();
    pool.end();
  }
}

console.log('🔧 Fixing PostgreSQL function...\n');
fixFunction();