
package com.salesstock.config;

import com.salesstock.repository.UserRepository;
import com.salesstock.entity.AppUser;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.CommandLineRunner;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;

@Component
public class DataSeeder implements CommandLineRunner {

    private final UserRepository userRepository;
    private final PasswordEncoder passwordEncoder;
    private final String adminPassword;
    private final String staffPassword;

    public DataSeeder(
            UserRepository userRepository,
            PasswordEncoder passwordEncoder,
            @Value("${app.seed.admin-password}") String adminPassword,
            @Value("${app.seed.staff-password}") String staffPassword) {

        this.userRepository = userRepository;
        this.passwordEncoder = passwordEncoder;
        this.adminPassword = adminPassword;
        this.staffPassword = staffPassword;
    }

    @Override
    public void run(String... args) {

        // Create Admin account if it does not exist
        if (userRepository.findByUsername("admin").isEmpty()) {
            AppUser admin = new AppUser(
                    "admin",
                    passwordEncoder.encode(adminPassword),
                    "ADMIN"
            );

            userRepository.save(admin);
            System.out.println("Admin account created successfully.");
        }

        // Create Staff account if it does not exist
        if (userRepository.findByUsername("staff").isEmpty()) {
            AppUser staff = new AppUser(
                    "staff",
                    passwordEncoder.encode(staffPassword),
                    "STAFF"
            );

            userRepository.save(staff);
            System.out.println("Staff account created successfully.");
        }
    }
}
